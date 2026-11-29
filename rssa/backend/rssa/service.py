"""Query orchestration: satellites, passes, freshness, tracks, positions."""

from __future__ import annotations

import json
import logging
import math
import os
import struct
import threading
import time
from collections import OrderedDict
from dataclasses import dataclass

import h3
import numpy as np

from . import aoi as aoi_mod
from . import astro, catalog, kernels
from .catalog import Sensor
from .ephem import NSAMP, STEP, Ephemeris, interp_states
from .store import Store, to_unix

log = logging.getLogger("rssa.service")

DEFAULT_CLASSES = ("imaging",)
# Numba's portable "workqueue" threading layer (the only one in slim images without
# TBB/OpenMP) crashes if parallel kernels are entered from two Python threads at once.
# Every parallel kernel call goes through this lock; each call already uses all cores.
KERNEL_LOCK = threading.Lock()
SAR_SQUINT_DEG = 10.0
DEG = math.pi / 180.0


@dataclass
class Asset:
    key: str
    norad: int
    sensor_index: int
    sensor: Sensor


def _r(x, nd=3):
    if x is None:
        return None
    if isinstance(x, float) and (math.isnan(x) or math.isinf(x)):
        return None
    return round(float(x), nd)


def _col(arr, nd=3):
    out = []
    for v in arr.tolist():
        if v is None or (isinstance(v, float) and (math.isnan(v) or math.isinf(v))):
            out.append(None)
        else:
            out.append(round(v, nd))
    return out


class Service:
    def __init__(self, store: Store):
        self.store = store
        self.entries = catalog.load_catalog()
        self.ephem = Ephemeris(store)
        self.lock = threading.RLock()
        self.sats: dict[int, dict] = {}
        self.assets: list[Asset] = []
        self.asset_index: dict[str, int] = {}
        self.sat_json: list[dict] = []
        self.version = 0
        self._cell_cache: dict = {}
        self._tile_cells_cache: dict = {}
        self._fresh_cache: "OrderedDict" = OrderedDict()
        self._fresh_bytes = 0
        self._fresh_lock = threading.Lock()
        self.rebuild()

    # ---------------------------------------------------------------- catalogue
    def rebuild(self) -> None:
        rows = self.store.latest_elements()
        sats: dict[int, dict] = {}
        assets: list[Asset] = []
        for r in rows:
            (norad, name, cospar, epoch, mm, ecc, inc, raan, argp, ma, bstar, mdot, mddot, elnum,
             rev, cls_type, obj_type, ops, owner, launch, site, period, apogee, perigee, rcs,
             orbit_type) = r
            cls, entry = catalog.classify(name, obj_type, self.entries)
            regime = catalog.orbit_regime(mm or 0.0, ecc or 0.0)
            if entry is not None:
                sensors = entry.sensors
            else:
                sensors = [catalog.estimated_sensor(regime)]
            a_km = (398600.4418 / (mm * 2 * math.pi / 86400.0) ** 2) ** (1 / 3) if mm else None
            sat = {
                "norad": int(norad),
                "name": name,
                "cospar": cospar,
                "class": cls,
                "regime": regime,
                "constellation": entry.name if entry else None,
                "operator": entry.operator if entry else None,
                "country": entry.country if entry else None,
                "confidence": entry.confidence if entry else "estimated",
                "notes": entry.notes if entry else None,
                "spec_source": "catalog" if entry else "estimated",
                "owner": owner,
                "owner_name": catalog.owner_name(owner),
                "object_type": obj_type,
                "ops_status": ops,
                "launch_date": launch.isoformat() if launch else None,
                "launch_site": site,
                "epoch": epoch.isoformat() + "Z",
                "mean_motion": mm,
                "period_min": 1440.0 / mm if mm else None,
                "eccentricity": ecc,
                "inclination": inc,
                "raan": raan,
                "arg_perigee": argp,
                "mean_anomaly": ma,
                "bstar": bstar,
                "semi_major_km": _r(a_km, 1),
                "apogee_km": _r(a_km * (1 + ecc) - astro.WGS84_A, 1) if a_km else apogee,
                "perigee_km": _r(a_km * (1 - ecc) - astro.WGS84_A, 1) if a_km else perigee,
                "rcs": rcs,
                "rev_at_epoch": rev,
                "sensors": [],
            }
            for i, s in enumerate(sensors):
                key = f"{norad}:{i}"
                assets.append(Asset(key, int(norad), i, s))
                sj = s.to_json()
                sj["asset"] = key
                sat["sensors"].append(sj)
            sats[int(norad)] = sat
        with self.lock:
            self.sats = sats
            self.assets = assets
            self.asset_index = {a.key: i for i, a in enumerate(assets)}
            self.sat_json = list(sats.values())
            self.version += 1
        log.info("catalogue rebuilt: %d satellites, %d sensor assets", len(sats), len(assets))

    def on_new_elements(self) -> None:
        self.rebuild()
        self.ephem.invalidate()

    def select_assets(self, classes=DEFAULT_CLASSES, asset_keys=None, norads=None,
                      include_estimated=True) -> list[int]:
        with self.lock:
            if asset_keys:
                return [self.asset_index[k] for k in asset_keys if k in self.asset_index]
            norad_set = set(int(n) for n in norads) if norads else None
            out = []
            for i, a in enumerate(self.assets):
                if norad_set is not None:
                    if a.norad in norad_set:
                        out.append(i)
                    continue
                sat = self.sats[a.norad]
                if sat["class"] not in classes:
                    continue
                if not include_estimated and a.sensor.est:
                    continue
                out.append(i)
            return out

    def _param_arrays(self, idx: list[int]):
        A = len(idx)
        kind = np.zeros(A, np.int64)
        for_rad = np.full(A, -1.0)
        swath_h = np.zeros(A)
        inc_min = np.zeros(A)
        inc_max = np.zeros(A)
        look = np.zeros(A, np.int64)
        min_el = np.zeros(A)
        squint = np.full(A, SAR_SQUINT_DEG * DEG)
        daylight = np.zeros(A, np.int64)
        for j, i in enumerate(idx):
            s = self.assets[i].sensor
            if s.type == "sar" and s.inc_min is not None:
                kind[j] = kernels.KIND_SAR
                inc_min[j] = s.inc_min * DEG
                inc_max[j] = s.inc_max * DEG
                look[j] = {"right": 1, "left": -1}.get(s.look or "both", 0)
            else:
                kind[j] = kernels.KIND_CONE
                if s.for_deg is not None:
                    for_rad[j] = s.for_deg * DEG
                elif s.swath:
                    for_rad[j] = -1.0
                else:
                    for_rad[j] = 30 * DEG
            swath_h[j] = (s.swath or 0.0) / 2.0
            min_el[j] = (s.min_el or 0.0) * DEG
            daylight[j] = 1 if s.daylight else 0
        return dict(kind=kind, for_rad=for_rad, swath_h=swath_h, inc_min=inc_min, inc_max=inc_max,
                    look=look, min_el=min_el, squint=squint, daylight=daylight)

    # ------------------------------------------------------------------ passes
    def passes(self, aoi_spec: dict, t_start: float, t_end: float, classes=DEFAULT_CLASSES,
               asset_keys=None, norads=None, include_estimated=True) -> dict:
        t_clock = time.time()
        area = aoi_mod.parse(aoi_spec)
        idx = self.select_assets(classes, asset_keys, norads, include_estimated)
        if t_end <= t_start:
            raise ValueError("end must be after start")
        if t_end - t_start > 62 * 86400:
            raise ValueError("time range limited to 62 days per query")
        params = self._param_arrays(idx)
        norad_list = sorted({self.assets[i].norad for i in idx})
        recs = []  # (asset_local, start, end, clipS, clipE, metrics[], epoch)
        # Search a margin around the window so passes that straddle an edge keep
        # their true start, end and closest approach.
        margin = 1800.0
        q_start, q_end = t_start - margin, t_end + margin
        for ch, a, b in self.ephem.chunks_for(q_start, q_end, norad_list):
            rows = ch.rows_for([self.assets[i].norad for i in idx])
            okm = np.array([r >= 0 and ch.ok[r] for r in rows])
            rows = np.where(okm, rows, -1).astype(np.int64)
            with KERNEL_LOCK:
                iv, n = kernels.find_intervals(
                    ch.P, ch.V, ch.t0, float(STEP), a, b, rows, params["kind"],
                    params["for_rad"], params["swath_h"], params["inc_min"], params["inc_max"],
                    params["look"], params["min_el"], params["squint"], area.pts, area.ups,
                    area.cen_unit, area.radius_rad, 256,
                )
            sel_a = np.repeat(np.arange(len(idx)), n)
            if len(sel_a) == 0:
                continue
            flat = np.concatenate([iv[k, : n[k]] for k in range(len(idx)) if n[k] > 0])
            with KERNEL_LOCK:
                met = kernels.pass_metrics(
                    ch.P, ch.V, ch.t0, float(STEP), sel_a.astype(np.int64), flat[:, 0].copy(),
                    flat[:, 1].copy(), rows, params["kind"], params["for_rad"], params["swath_h"],
                    params["inc_min"], params["inc_max"], params["look"], params["min_el"],
                    params["squint"], area.pts, area.ups, area.lat, area.lon,
                )
            for k in range(len(sel_a)):
                recs.append((int(sel_a[k]), flat[k, 0], flat[k, 1], flat[k, 2], flat[k, 3], met[k],
                             float(ch.epoch[rows[sel_a[k]]])))
        recs = self._merge_chunk_edges(recs, q_start, q_end)
        recs = [
            (r[0], r[1], r[2], 1.0 if r[1] < t_start else 0.0, 1.0 if r[2] > t_end else 0.0, r[5], r[6])
            for r in recs if r[2] >= t_start and r[1] <= t_end
        ]
        out = self._passes_json(recs, idx, params)
        out["aoi"] = {
            "type": area.kind,
            "centroid": area.centroid,
            "polygon": area.polygon,
            "area_km2": round(area.area_km2, 3),
            "samples": int(len(area.lat)),
        }
        out["range"] = [t_start, t_end]
        out["assets_considered"] = len(idx)
        out["satellites_considered"] = len(norad_list)
        out["compute_ms"] = int((time.time() - t_clock) * 1000)
        return out

    @staticmethod
    def _merge_chunk_edges(recs, t_start, t_end):
        recs.sort(key=lambda r: (r[0], r[1]))
        merged = []
        for r in recs:
            if merged:
                p = merged[-1]
                # pass split by a day-chunk boundary
                if p[0] == r[0] and p[4] == 1.0 and r[3] == 1.0 and abs(p[2] - r[1]) < 1.0 \
                        and abs(r[1] - round(r[1] / 86400) * 86400) < 1.0:
                    best = p if p[5][kernels.M_RANGE_MIN] <= r[5][kernels.M_RANGE_MIN] else r
                    met = best[5].copy()
                    met[kernels.M_COV_FOR] = max(p[5][kernels.M_COV_FOR], r[5][kernels.M_COV_FOR])
                    met[kernels.M_EL_MAX] = max(p[5][kernels.M_EL_MAX], r[5][kernels.M_EL_MAX])
                    met[kernels.M_ON_MIN] = min(p[5][kernels.M_ON_MIN], r[5][kernels.M_ON_MIN])
                    met[kernels.M_AZ_START] = p[5][kernels.M_AZ_START]
                    met[kernels.M_EL_START] = p[5][kernels.M_EL_START]
                    met[kernels.M_ON_START] = p[5][kernels.M_ON_START]
                    met[kernels.M_AZ_END] = r[5][kernels.M_AZ_END]
                    met[kernels.M_EL_END] = r[5][kernels.M_EL_END]
                    met[kernels.M_ON_END] = r[5][kernels.M_ON_END]
                    merged[-1] = (p[0], p[1], r[2], p[3], r[4], met, best[6])
                    continue
            merged.append(r)
        return merged

    def _passes_json(self, recs, idx, params):
        N = len(recs)
        cols: dict[str, list] = {}
        if N == 0:
            return {"count": 0, "passes": {}}
        asset_local = np.array([r[0] for r in recs])
        start = np.array([r[1] for r in recs])
        end = np.array([r[2] for r in recs])
        clip_s = np.array([r[3] for r in recs])
        clip_e = np.array([r[4] for r in recs])
        M = np.array([r[5] for r in recs])
        epoch = np.array([r[6] for r in recs])
        keys = [self.assets[idx[a]].key for a in asset_local]
        sensors = [self.assets[idx[a]].sensor for a in asset_local]
        norads = [self.assets[idx[a]].norad for a in asset_local]
        tca = M[:, kernels.M_TCA]
        rng = M[:, kernels.M_RANGE]
        alt = M[:, kernels.M_ALT]
        inc = M[:, kernels.M_INC]
        # Effective GSD at TCA: GSD0 * (R / h) / sqrt(cos(theta_inc)) for passive sensors;
        # SAR ground-range resolution degrades as 1/sin(theta_inc) relative to ~45 deg reference.
        gsd0 = np.array([s.gsd if s.gsd is not None else np.nan for s in sensors], float)
        is_sar = np.array([s.type == "sar" for s in sensors])
        with np.errstate(invalid="ignore", divide="ignore"):
            g_passive = gsd0 * (rng / alt) / np.sqrt(np.cos(inc))
            g_sar = gsd0
        gsd_eff = np.where(is_sar, g_sar, g_passive)
        cols["asset"] = keys
        cols["norad"] = norads
        cols["start"] = _col(start, 1)
        cols["end"] = _col(end, 1)
        cols["tca"] = _col(tca, 1)
        cols["duration"] = _col(end - start, 1)
        cols["clipped"] = [int(a) | (int(b) << 1) for a, b in zip(clip_s, clip_e)]
        R2D = 180.0 / math.pi
        cols["off_nadir"] = _col(M[:, kernels.M_ON_TCA] * R2D, 2)
        cols["off_nadir_min"] = _col(M[:, kernels.M_ON_MIN] * R2D, 2)
        cols["off_nadir_start"] = _col(M[:, kernels.M_ON_START] * R2D, 2)
        cols["off_nadir_end"] = _col(M[:, kernels.M_ON_END] * R2D, 2)
        cols["elevation"] = _col(M[:, kernels.M_EL_TCA] * R2D, 2)
        cols["elevation_max"] = _col(M[:, kernels.M_EL_MAX] * R2D, 2)
        cols["azimuth"] = _col(M[:, kernels.M_AZ_TCA] * R2D, 2)
        cols["az_start"] = _col(M[:, kernels.M_AZ_START] * R2D, 2)
        cols["el_start"] = _col(M[:, kernels.M_EL_START] * R2D, 2)
        cols["az_end"] = _col(M[:, kernels.M_AZ_END] * R2D, 2)
        cols["el_end"] = _col(M[:, kernels.M_EL_END] * R2D, 2)
        cols["range_km"] = _col(rng, 1)
        cols["range_min_km"] = _col(M[:, kernels.M_RANGE_MIN], 1)
        cols["ground_dist_km"] = _col(M[:, kernels.M_GROUND_DIST], 1)
        cols["altitude_km"] = _col(alt, 1)
        cols["incidence"] = _col(inc * R2D, 2)
        cols["incidence_min"] = _col(M[:, kernels.M_INC_MIN] * R2D, 2)
        cols["incidence_max"] = _col(M[:, kernels.M_INC_MAX] * R2D, 2)
        cols["look"] = ["right" if v > 0 else "left" for v in M[:, kernels.M_LOOK]]
        cols["direction"] = ["asc" if v > 0.5 else "desc" for v in M[:, kernels.M_ASC]]
        cols["heading"] = _col(M[:, kernels.M_HEADING] * R2D, 1)
        cols["sun_el"] = _col(M[:, kernels.M_SUN_EL] * R2D, 2)
        cols["sun_az"] = _col(M[:, kernels.M_SUN_AZ] * R2D, 1)
        cols["local_solar_time"] = _col(M[:, kernels.M_LST], 3)
        cols["coverage"] = _col(M[:, kernels.M_COV_FOR] * 100, 1)
        swc = M[:, kernels.M_COV_SWATH] * 100
        swc = np.where(np.array([s.type == "rf" for s in sensors]), np.nan, swc)
        cols["swath_coverage"] = _col(swc, 1)
        cols["sub_lat"] = _col(M[:, kernels.M_SUB_LAT] * R2D, 4)
        cols["sub_lon"] = _col(M[:, kernels.M_SUB_LON] * R2D, 4)
        cols["speed_kms"] = _col(M[:, kernels.M_SPEED], 3)
        cols["gsd_eff"] = _col(gsd_eff, 3)
        cols["tle_epoch"] = _col(epoch, 0)
        cols["tle_age_days"] = _col((tca - epoch) / 86400.0, 2)
        order = np.argsort(tca)
        for k in list(cols):
            cols[k] = [cols[k][i] for i in order]
        return {"count": N, "passes": cols}

    # --------------------------------------------------------------- freshness
    FRESH_BIN = 600.0  # seconds; 144 bins = 18 bytes per cell per day

    @staticmethod
    def _prepare_cells(cells: list[str], res: int, vp=None, vp_rad: float | None = None) -> dict:
        """Bucket-ordered cell arrays for the freshness kernel.

        ``order[i]`` is the index in ``cells`` of the i-th cell in kernel order.
        """
        units = np.array([h3.cell_to_latlng(c) for c in cells]) if cells else np.zeros((0, 2))
        cu = astro.latlon_to_unit(units[:, 0], units[:, 1]) if len(cells) else np.zeros((0, 3))
        cell_rad = h3.average_hexagon_edge_length(res, unit="km") * 1.05 / astro.R_MEAN
        # Coarse buckets: iterating empty buckets costs more than testing extra cells.
        b_deg = 8.0
        n_blat = int(math.ceil(180.0 / b_deg))
        n_blon = int(math.ceil(360.0 / b_deg))
        bi = np.clip(((units[:, 0] + 90.0) / b_deg).astype(np.int64), 0, n_blat - 1)
        bj = np.clip(((units[:, 1] + 180.0) / b_deg).astype(np.int64), 0, n_blon - 1)
        bk = bi * n_blon + bj
        order = np.argsort(bk, kind="stable")
        cu = np.ascontiguousarray(cu[order]) if len(cells) else cu
        counts = np.bincount(bk, minlength=n_blat * n_blon)
        b_start = np.concatenate([[0], np.cumsum(counts)]).astype(np.int64)
        if vp is None:
            vp = np.array([0.0, 0.0, 1.0])
            vp_rad = math.pi * 2
        return dict(cells=[cells[i] for i in order], order=order, res=res, cu=cu,
                    cell_rad=cell_rad, b_deg=b_deg, n_blat=n_blat, n_blon=n_blon,
                    b_start=b_start, vp=np.asarray(vp, float), vp_rad=float(vp_rad))

    @staticmethod
    def _ids_bytes(cells: list[str]) -> bytes:
        ints = np.array([int(c, 16) for c in cells], dtype=np.uint64)
        inter = np.empty(len(cells) * 2, np.uint32)
        inter[0::2] = (ints >> np.uint64(32)).astype(np.uint32)
        inter[1::2] = (ints & np.uint64(0xFFFFFFFF)).astype(np.uint32)
        return inter.tobytes()

    def _cell_setup(self, res: int, bbox):
        key = (res, tuple(round(x, 3) for x in bbox) if bbox else None)
        hit = self._cell_cache.get(key)
        if hit is not None:
            return hit
        cells, res2 = self._cells(res, bbox)
        vp = vp_rad = None
        if bbox:
            cell_rad = h3.average_hexagon_edge_length(res2, unit="km") * 1.05 / astro.R_MEAN
            w, s_, e, n = bbox
            if e < w:
                e += 360
            clat = (s_ + n) / 2
            clon = ((w + e) / 2 + 540) % 360 - 180
            vp = astro.latlon_to_unit(clat, clon)
            corners = astro.latlon_to_unit(np.array([s_, s_, n, n, s_, n]),
                                           np.array([w, e, w, e, (w + e) / 2, (w + e) / 2]))
            vp_rad = float(np.arccos(np.clip(corners @ vp, -1, 1)).max()) + 2 * cell_rad
        setup = self._prepare_cells(cells, res2, vp, vp_rad)
        setup["ids"] = self._ids_bytes(setup["cells"])
        if len(self._cell_cache) > 24:
            self._cell_cache.pop(next(iter(self._cell_cache)))
        self._cell_cache[key] = setup
        return setup

    def _fresh_params(self, classes, asset_keys, norads, include_estimated, types,
                      require_daylight, min_el, cap_off_nadir, sun_min):
        """Selected assets, kernel parameters and a hashable filter key."""
        idx = self.select_assets(classes, asset_keys, norads, include_estimated)
        if types is not None:
            tset = set(types)
            idx = [i for i in idx if self.assets[i].sensor.type in tset]
        params = self._param_arrays(idx)
        if not require_daylight:
            params["daylight"][:] = 0
        if min_el is not None:
            params["min_el"] = np.maximum(params["min_el"], float(min_el) * DEG)
        cap = float(cap_off_nadir) * DEG if cap_off_nadir is not None else -1.0
        key = (self.version, self.ephem.generation, hash(tuple(idx)), round(cap, 6),
               float(sun_min), bool(require_daylight), None if min_el is None else float(min_el))
        return idx, params, cap, key

    def _fresh_kernel(self, day: int, setup: dict, idx, params, cap, sun_min) -> np.ndarray:
        """(nbytes_per_day, Nc) bitsets for one UTC day, in ``setup`` (bucket) order."""
        nb = int(86400 / self.FRESH_BIN)
        nbytes = (nb + 7) // 8
        Nc = len(setup["cells"])
        if not idx or not Nc:
            return np.zeros((nbytes, Nc), np.uint8)
        t0 = day * 86400.0
        norad_list = sorted({self.assets[i].norad for i in idx})
        ch = self.ephem.chunk(day, norad_list)
        rows = ch.rows_for([self.assets[i].norad for i in idx])
        okm = np.array([r >= 0 and ch.ok[r] for r in rows])
        rows = np.where(okm, rows, -1).astype(np.int64)
        nthreads = max(1, min(8, os.cpu_count() or 1))
        with KERNEL_LOCK:
            return kernels.freshness_bits(
                ch.P, ch.V, ch.t0, float(STEP), t0, t0 + 86400.0, rows, params["kind"],
                params["for_rad"], params["swath_h"], params["inc_min"], params["inc_max"],
                params["look"], params["min_el"], params["squint"], params["daylight"], cap,
                float(sun_min) * DEG, ch.sun, t0, self.FRESH_BIN, nb, setup["cu"],
                setup["cell_rad"], -90.0, setup["b_deg"], setup["n_blat"], setup["n_blon"],
                setup["b_start"], setup["vp"], setup["vp_rad"], nthreads, 60.0,
            )

    def _cache_put(self, key, bits: np.ndarray) -> None:
        self._fresh_cache[key] = bits
        self._fresh_bytes += bits.nbytes
        while self._fresh_bytes > 400e6 and len(self._fresh_cache) > 1:
            _, old = self._fresh_cache.popitem(last=False)
            self._fresh_bytes -= old.nbytes

    def _fresh_day(self, day: int, setup, idx, params, cap, sun_min, key_base):
        key = key_base + (day,)
        hit = self._fresh_cache.get(key)
        if hit is not None:
            self._fresh_cache.move_to_end(key)
            return hit
        bits = self._fresh_kernel(day, setup, idx, params, cap, sun_min)
        self._cache_put(key, bits)
        return bits

    @staticmethod
    def _fresh_window(view_start, view_end, lookback_h, lookahead_h, mode):
        w0 = view_start - (lookback_h * 3600.0 if mode in ("last", "both") else 0.0)
        w1 = view_end + (lookahead_h * 3600.0 if mode in ("next", "both") else 0.0)
        if w1 - w0 > 45 * 86400:
            raise ValueError("freshness window limited to 45 days")
        return int(math.floor(w0 / 86400.0)), int(math.floor((w1 - 1e-6) / 86400.0))

    @staticmethod
    def _pack(header: dict, *blocks: bytes) -> bytes:
        hb = json.dumps(header).encode()
        pad = (8 - (4 + len(hb)) % 8) % 8
        hb += b" " * pad
        return struct.pack("<I", len(hb)) + hb + b"".join(blocks)

    def freshness(self, view_start: float, view_end: float, lookback_h: float = 72.0,
                  lookahead_h: float = 72.0, res: int = 3, bbox=None, classes=DEFAULT_CLASSES,
                  asset_keys=None, norads=None, include_estimated=True, cap_off_nadir=None,
                  min_el=None, sun_min=10.0, require_daylight=True, mode="last",
                  types=None) -> bytes:
        """Bitsets of capture opportunities per H3 cell, 10-minute bins, whole UTC days.

        Binary layout: uint32 header length, header JSON (padded to 8 bytes), then
        ncells x (uint32 hi, uint32 lo) H3 indices, then ncells x nbytes bitsets
        (bit b of byte k = bin 8k+b, LSB first).
        """
        t_clock = time.time()
        d0, d1 = self._fresh_window(view_start, view_end, lookback_h, lookahead_h, mode)
        setup = self._cell_setup(res, bbox)
        idx, params, cap, fkey = self._fresh_params(
            classes, asset_keys, norads, include_estimated, types, require_daylight, min_el,
            cap_off_nadir, sun_min)
        key_base = ("grid", setup["res"], tuple(round(x, 3) for x in bbox) if bbox else None) + fkey
        with self._fresh_lock:
            days = [self._fresh_day(d, setup, idx, params, cap, sun_min, key_base)
                    for d in range(d0, d1 + 1)]
        bits = np.concatenate(days, axis=0) if days else np.zeros((0, len(setup["cells"])), np.uint8)
        bits = np.ascontiguousarray(bits.T)
        header = {
            "w0": d0 * 86400.0, "w1": (d1 + 1) * 86400.0, "bin_sec": self.FRESH_BIN,
            "nbins": bits.shape[1] * 8, "nbytes": int(bits.shape[1]), "ncells": len(setup["cells"]),
            "res": setup["res"], "assets": len(idx),
            "satellites": len({self.assets[i].norad for i in idx}),
            "mode": mode, "view": [view_start, view_end], "lookback_h": lookback_h,
            "lookahead_h": lookahead_h, "compute_ms": int((time.time() - t_clock) * 1000),
        }
        return self._pack(header, setup["ids"], bits.tobytes())

    # ----------------------------------------------------------- freshness LOD
    MAX_TILES = 64
    MAX_CELL_RES = 9

    def _tile_cells(self, tile: str, k: int) -> list[str]:
        key = (tile, k)
        hit = self._tile_cells_cache.get(key)
        if hit is None:
            hit = sorted(h3.cell_to_children(tile, h3.get_resolution(tile) + k))
            if len(self._tile_cells_cache) > 4096:
                self._tile_cells_cache.pop(next(iter(self._tile_cells_cache)))
            self._tile_cells_cache[key] = hit
        return hit

    def freshness_tiles(self, tiles: list[str], view_start: float, view_end: float,
                        lookback_h: float = 72.0, lookahead_h: float = 72.0,
                        classes=DEFAULT_CLASSES, asset_keys=None, norads=None,
                        include_estimated=True, cap_off_nadir=None, min_el=None, sun_min=10.0,
                        require_daylight=True, mode="last", types=None) -> bytes:
        """Freshness for a set of H3 "tiles" (level-of-detail requests).

        Each tile is ``"<h3 index>:<k>"``: the bitsets of its children ``k`` levels
        finer (1 <= k <= 3, child resolution <= 9). Results are cached per
        (filters, tile, k, UTC day), so panning and zooming only computes new tiles.

        Binary layout: uint32 header length, header JSON (``tiles`` lists each tile
        and its cell count, in response order), then all cell ids (uint32 hi, lo)
        tile after tile, then all bitsets (ncells x nbytes) tile after tile.
        """
        t_clock = time.time()
        req: list[tuple[str, int]] = []
        seen = set()
        for t in tiles:
            h, _, kk = str(t).partition(":")
            k = int(kk or 3)
            if not h3.is_valid_cell(h) or not 1 <= k <= 3:
                raise ValueError(f"invalid tile {t!r}")
            if h3.get_resolution(h) + k > self.MAX_CELL_RES:
                raise ValueError(f"tile {t!r} finer than resolution {self.MAX_CELL_RES}")
            if (h, k) not in seen:
                seen.add((h, k))
                req.append((h, k))
        if len(req) > self.MAX_TILES:
            raise ValueError(f"at most {self.MAX_TILES} tiles per request")
        d0, d1 = self._fresh_window(view_start, view_end, lookback_h, lookahead_h, mode)
        idx, params, cap, fkey = self._fresh_params(
            classes, asset_keys, norads, include_estimated, types, require_daylight, min_el,
            cap_off_nadir, sun_min)
        computed = 0
        local: dict = {}
        with self._fresh_lock:
            for d in range(d0, d1 + 1):
                missing = [(h, k) for h, k in req if ("tile", h, k, d) + fkey not in self._fresh_cache]
                # One kernel call per child resolution (the kernel inflates by one cell radius).
                by_res: dict[int, list[tuple[str, int]]] = {}
                for h, k in missing:
                    by_res.setdefault(h3.get_resolution(h) + k, []).append((h, k))
                for cres, group in by_res.items():
                    cells: list[str] = []
                    spans = []
                    for h, k in group:
                        cs = self._tile_cells(h, k)
                        spans.append((h, k, len(cells), len(cells) + len(cs)))
                        cells.extend(cs)
                    centers = np.array([h3.cell_to_latlng(h) for h, _ in group])
                    cu = astro.latlon_to_unit(centers[:, 0], centers[:, 1])
                    m = cu.sum(axis=0)
                    norm = np.linalg.norm(m)
                    tile_rad = max(h3.average_hexagon_edge_length(h3.get_resolution(h), unit="km")
                                   for h, _ in group) * 1.6 / astro.R_MEAN
                    if norm > 1e-6:
                        vp = m / norm
                        vp_rad = float(np.arccos(np.clip(cu @ vp, -1, 1)).max()) + tile_rad
                    else:
                        vp, vp_rad = None, None
                    if vp_rad is not None and vp_rad > math.pi / 2:
                        vp, vp_rad = None, None
                    setup = self._prepare_cells(cells, cres, vp, vp_rad)
                    bits_k = self._fresh_kernel(d, setup, idx, params, cap, sun_min)
                    computed += len(cells)
                    inv = np.empty_like(setup["order"])
                    inv[setup["order"]] = np.arange(len(cells))
                    bits_in = bits_k[:, inv]  # back to request order
                    for h, k, a, b in spans:
                        key = ("tile", h, k, d) + fkey
                        local[key] = np.ascontiguousarray(bits_in[:, a:b])
                        self._cache_put(key, local[key])
            parts_ids = []
            parts_bits = []
            meta = []
            for h, k in req:
                days = []
                for d in range(d0, d1 + 1):
                    key = ("tile", h, k, d) + fkey
                    hit = local.get(key)
                    if hit is None:
                        hit = self._fresh_cache[key]
                        self._fresh_cache.move_to_end(key)
                    days.append(hit)
                cells = self._tile_cells(h, k)
                bits = np.ascontiguousarray(np.concatenate(days, axis=0).T)
                parts_ids.append(self._ids_bytes(cells))
                parts_bits.append(bits.tobytes())
                meta.append({"tile": h, "k": k, "res": h3.get_resolution(h) + k, "n": len(cells)})
        nbytes = 18 * (d1 - d0 + 1)
        header = {
            "w0": d0 * 86400.0, "w1": (d1 + 1) * 86400.0, "bin_sec": self.FRESH_BIN,
            "nbins": nbytes * 8, "nbytes": nbytes, "tiles": meta,
            "ncells": sum(m["n"] for m in meta), "assets": len(idx),
            "satellites": len({self.assets[i].norad for i in idx}), "mode": mode,
            "computed_cells": computed, "compute_ms": int((time.time() - t_clock) * 1000),
        }
        return self._pack(header, *parts_ids, *parts_bits)

    @staticmethod
    def _cells(res: int, bbox) -> tuple[list[str], int]:
        res = int(max(0, min(7, res)))
        while True:
            if bbox is None:
                cells = []
                for c0 in h3.get_res0_cells():
                    cells.extend(h3.cell_to_children(c0, res))
            else:
                w, s, e, n = bbox
                s = max(-89.9, s)
                n = min(89.9, n)
                if e < w:
                    e += 360
                if e - w >= 359:
                    w, e = -180, 180
                # Split into <= 90 degree-wide boxes so polygons stay well-formed.
                cells = set()
                x = w
                while x < e:
                    x2 = min(e, x + 90)
                    ring = [(s, x), (s, x2), (n, x2), (n, x), (s, x)]
                    ring = [(la, ((lo + 540) % 360) - 180 if lo > 180 else lo) for la, lo in ring]
                    try:
                        poly = h3.LatLngPoly(ring[:-1])
                        cells.update(h3.polygon_to_cells_experimental(poly, res, contain="overlap"))
                    except Exception:  # noqa: BLE001
                        poly = h3.LatLngPoly(ring[:-1])
                        cells.update(h3.polygon_to_cells(poly, res))
                    x = x2
                cells = sorted(cells)
            if len(cells) <= 90000 or res == 0:
                return cells, res
            res -= 1

    # ------------------------------------------------------------------ tracks
    def tracks(self, norads: list[int], t_start: float, t_end: float, step: float = 30.0) -> dict:
        if t_end - t_start > 10 * 86400:
            raise ValueError("track window limited to 10 days")
        n_samples = (t_end - t_start) / step
        if n_samples > 20000:
            step = (t_end - t_start) / 20000
        times = np.arange(t_start, t_end + 1e-6, step)
        out = []
        for norad in norads:
            sat = self.sats.get(int(norad))
            if not sat:
                continue
            pos_all = []
            vel_all = []
            for ch, a, b in self.ephem.chunks_for(t_start, t_end + step, [norad]):
                m = (times >= a) & (times < b) if b < t_end + step else (times >= a) & (times <= b)
                if not m.any():
                    continue
                row = ch.index.get(int(norad), -1)
                if row < 0 or not ch.ok[row]:
                    continue
                p, v = interp_states(ch, np.array([row]), times[m])
                pos_all.append((times[m], p[0], v[0]))
            if not pos_all:
                continue
            t = np.concatenate([x[0] for x in pos_all])
            P = np.concatenate([x[1] for x in pos_all])
            V = np.concatenate([x[2] for x in pos_all])
            lat, lon, alt = ecef_to_geodetic_np(P)
            r = np.linalg.norm(P, axis=1)
            u = P / r[:, None]
            right = np.cross(V, P)
            right -= (right * u).sum(1)[:, None] * u
            right /= np.linalg.norm(right, axis=1)[:, None]
            jd = astro.unix_to_jd(t)
            sun = astro.sun_ecef_array(jd)
            sun_el = np.degrees(np.arcsin(np.clip((u * sun).sum(1), -1, 1)))
            sensors = []
            for i, s in enumerate(sat["sensors"]):
                edges = {}
                if s["type"] == "sar" and s.get("inc"):
                    inc0, inc1 = (np.radians(s["inc"][0]), np.radians(s["inc"][1]))
                    near = inc0 - np.arcsin(astro.R_MEAN / r * np.sin(inc0))
                    far = inc1 - np.arcsin(astro.R_MEAN / r * np.sin(inc1))
                    sides = {"right": [1], "left": [-1]}.get(s.get("look") or "both", [1, -1])
                    for sd in sides:
                        nm = "right" if sd > 0 else "left"
                        edges[f"{nm}_near"] = _edge(u, right, sd * near)
                        edges[f"{nm}_far"] = _edge(u, right, sd * far)
                else:
                    if s.get("for") is not None:
                        lam = np.array([astro.reach_angle(np.radians(s["for"]), rr) for rr in r])
                        lam = np.minimum(lam, np.array([astro.reach_for_elevation(np.radians(s.get("min_el") or 0), rr) for rr in r]))
                        edges["for_left"] = _edge(u, right, -lam)
                        edges["for_right"] = _edge(u, right, lam)
                    if s.get("swath"):
                        lam = (s["swath"] / 2.0) / astro.R_MEAN
                        edges["swath_left"] = _edge(u, right, -lam)
                        edges["swath_right"] = _edge(u, right, lam)
                sensors.append({"asset": s["asset"], "type": s["type"], "edges": edges})
            out.append({
                "norad": int(norad),
                "t": _col(t, 1),
                "lon": _col(np.degrees(lon), 4),
                "lat": _col(np.degrees(lat), 4),
                "alt": _col(alt, 2),
                "sun_el": _col(sun_el, 1),
                "sensors": sensors,
            })
        return {"step": step, "tracks": out}

    # --------------------------------------------------------------- positions
    def positions(self, t_start: float, t_end: float, step: float, classes=DEFAULT_CLASSES,
                  norads=None) -> bytes:
        """Binary: header JSON + uint32 norads + float32 [sat][time][lon,lat,alt]."""
        if t_end - t_start > 6 * 3600:
            raise ValueError("position window limited to 6 hours")
        step = max(10.0, float(step))
        times = np.arange(t_start, t_end + 1e-6, step)
        with self.lock:
            if norads:
                sel = [int(n) for n in norads if int(n) in self.sats]
            else:
                sel = [n for n, s in self.sats.items() if s["class"] in classes]
        sel = sorted(sel)
        T = len(times)
        out = np.full((len(sel), T, 3), np.nan, np.float32)
        pos = {n: i for i, n in enumerate(sel)}
        for ch, a, b in self.ephem.chunks_for(t_start, t_end + step, sel):
            m = (times >= a) & (times < b)
            if not m.any():
                continue
            rows = ch.rows_for(sel)
            good = np.array([r >= 0 and ch.ok[r] for r in rows])
            gi = np.nonzero(good)[0]
            if len(gi) == 0:
                continue
            p, _ = interp_states(ch, rows[gi], times[m])
            lat, lon, alt = ecef_to_geodetic_np(p.reshape(-1, 3))
            res = np.stack([np.degrees(lon), np.degrees(lat), alt], axis=-1).reshape(len(gi), m.sum(), 3)
            out[gi[:, None], np.nonzero(m)[0][None, :]] = res.astype(np.float32)
        header = json.dumps({"t0": float(times[0]) if T else t_start, "step": step, "nt": T,
                             "ns": len(sel)}).encode()
        pad = (4 - (4 + len(header)) % 4) % 4
        header += b" " * pad
        return (struct.pack("<I", len(header)) + header + np.array(sel, np.uint32).tobytes()
                + out.tobytes())

    def status(self) -> dict:
        with self.lock:
            classes = {}
            for s in self.sats.values():
                classes[s["class"]] = classes.get(s["class"], 0) + 1
            n_assets = len(self.assets)
        return {
            "version": self.version,
            "satellites": len(self.sats),
            "assets": n_assets,
            "classes": classes,
            "ephemeris": self.ephem.stats(),
            "catalog_entries": len(self.entries),
        }


def _edge(u: np.ndarray, right: np.ndarray, lam) -> dict:
    lam = np.broadcast_to(np.asarray(lam, float), (u.shape[0],))
    p = np.cos(lam)[:, None] * u + np.sin(lam)[:, None] * right
    lat = np.degrees(np.arcsin(np.clip(p[:, 2], -1, 1)))
    lon = np.degrees(np.arctan2(p[:, 1], p[:, 0]))
    return {"lon": _col(lon, 4), "lat": _col(lat, 4)}


def ecef_to_geodetic_np(P: np.ndarray):
    x, y, z = P[..., 0], P[..., 1], P[..., 2]
    a = astro.WGS84_A
    e2 = astro.WGS84_E2
    b = astro.WGS84_B
    ep2 = (a * a - b * b) / (b * b)
    p = np.sqrt(x * x + y * y)
    th = np.arctan2(z * a, p * b)
    lon = np.arctan2(y, x)
    lat = np.arctan2(z + ep2 * b * np.sin(th) ** 3, p - e2 * a * np.cos(th) ** 3)
    n = a / np.sqrt(1 - e2 * np.sin(lat) ** 2)
    with np.errstate(invalid="ignore", divide="ignore"):
        alt = p / np.cos(lat) - n
    return lat, lon, alt


__all__ = ["Service", "NSAMP", "to_unix"]
