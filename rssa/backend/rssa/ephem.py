"""Earth-fixed ephemeris cache.

Positions and velocities are computed with SGP4 at 60 s spacing for one UTC day
at a time ("day chunk", 1441 samples so that interpolation never needs the next
chunk) and stored as float32. Kernels interpolate between samples with cubic
Hermite polynomials, which is accurate to metres for LEO at this spacing.

For each day the element set whose epoch is nearest to that day's noon is used,
so once history accumulates (or is backfilled from Space-Track) past days are
propagated from contemporaneous elements.
"""

from __future__ import annotations

import logging
import math
import multiprocessing as mp
import threading
from collections import OrderedDict
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timezone

import numpy as np

from . import astro, config
from .store import Store, to_unix

log = logging.getLogger("rssa.ephem")

STEP = config.EPHEM_STEP_S
NSAMP = 86400 // STEP + 1


@dataclass
class DayChunk:
    day: int  # Unix day number (floor(t / 86400))
    t0: float
    norads: np.ndarray  # (N,) int64
    P: np.ndarray  # (N, NSAMP, 3) float32 km, ECEF
    V: np.ndarray  # (N, NSAMP, 3) float32 km/s, ECEF
    epoch: np.ndarray  # (N,) float64 unix seconds of the element set used
    ok: np.ndarray  # (N,) bool  propagation succeeded for whole day
    sun: np.ndarray  # (NSAMP, 3) float64 ECEF unit vector to the Sun
    index: dict = field(default_factory=dict)

    @property
    def nbytes(self) -> int:
        return self.P.nbytes + self.V.nbytes

    def rows_for(self, norads) -> np.ndarray:
        return np.array([self.index.get(int(n), -1) for n in norads], dtype=np.int64)


def _elements_to_satrec(row):
    from sgp4.api import WGS72, Satrec
    from sgp4.omm import _ndot_units, _nddot_units  # type: ignore[attr-defined]

    (norad, epoch, mm, ecc, inc, raan, argp, ma, bstar, mdot, mddot, _objid) = row
    ep = epoch if isinstance(epoch, datetime) else datetime.fromisoformat(str(epoch))
    epoch_days = (ep - datetime(1949, 12, 31)).total_seconds() / 86400.0
    s = Satrec()
    s.sgp4init(
        WGS72, "i", int(norad) if int(norad) < 100000 else 0, epoch_days, float(bstar),
        float(mdot) / _ndot_units, float(mddot) / _nddot_units, float(ecc),
        math.radians(argp), math.radians(inc), math.radians(ma),
        float(mm) / 720.0 * math.pi, math.radians(raan),
    )
    return s


def propagate_rows(rows, t0: float):
    """Propagate element rows over one day. Returns (P, V, ok) as float32/bool."""
    from sgp4.api import SatrecArray

    times = t0 + np.arange(NSAMP) * STEP
    jd = astro.unix_to_jd(times)
    jd_i = np.floor(jd)
    fr = jd - jd_i
    sats = [_elements_to_satrec(r) for r in rows]
    if not sats:
        return (np.zeros((0, NSAMP, 3), np.float32),) * 2 + (np.zeros(0, bool),)
    e, r, v = SatrecArray(sats).sgp4(jd_i, fr)
    ok = (e == 0).all(axis=1) & np.isfinite(r).all(axis=(1, 2))
    r = np.where(np.isfinite(r), r, 0.0)
    v = np.where(np.isfinite(v), v, 0.0)
    P, V = astro.teme_to_ecef(r, v, jd)
    return P.astype(np.float32), V.astype(np.float32), ok


def _worker_propagate(args):
    rows, t0 = args
    return propagate_rows(rows, t0)


class Ephemeris:
    def __init__(self, store: Store, cache_bytes: int = config.EPHEM_CACHE_BYTES):
        self.store = store
        self.cache_bytes = cache_bytes
        self.cache: OrderedDict[int, DayChunk] = OrderedDict()
        self.lock = threading.RLock()
        self._pool: ProcessPoolExecutor | None = None
        self.generation = 0

    # ------------------------------------------------------------------ pool
    def _get_pool(self) -> ProcessPoolExecutor | None:
        if config.WORKERS <= 1:
            return None
        if self._pool is None:
            self._pool = ProcessPoolExecutor(config.WORKERS, mp_context=mp.get_context("spawn"))
        return self._pool

    def shutdown(self) -> None:
        if self._pool:
            self._pool.shutdown(cancel_futures=True)

    def invalidate(self) -> None:
        with self.lock:
            self.cache.clear()
            self.generation += 1

    # ----------------------------------------------------------------- chunks
    def _compute(self, day: int, norads: list[int]):
        t0 = day * 86400.0
        noon = datetime.fromtimestamp(t0 + 43200, tz=timezone.utc).replace(tzinfo=None)
        rows = self.store.elements_nearest(norads, noon)
        found = [int(r[0]) for r in rows]
        epochs = np.array([to_unix(r[1]) for r in rows], dtype=np.float64)
        pool = self._get_pool() if len(rows) > 400 else None
        res = None
        if pool is not None:
            n = max(1, math.ceil(len(rows) / (config.WORKERS * 2)))
            parts = [rows[i : i + n] for i in range(0, len(rows), n)]
            try:
                res = list(pool.map(_worker_propagate, [(p, t0) for p in parts]))
            except Exception as exc:  # noqa: BLE001 - fall back to in-process propagation
                log.warning("process pool failed (%s); propagating in-process", exc)
                self._pool = None
                config.WORKERS = 1
        if res is None:
            P, V, ok = propagate_rows(rows, t0)
        else:
            P = np.concatenate([r[0] for r in res])
            V = np.concatenate([r[1] for r in res])
            ok = np.concatenate([r[2] for r in res])
        return np.array(found, dtype=np.int64), P, V, epochs, ok

    def chunk(self, day: int, norads) -> DayChunk:
        """Day chunk containing at least ``norads`` (extended on demand)."""
        norads = [int(n) for n in norads]
        with self.lock:
            ch = self.cache.get(day)
            if ch is None:
                t0 = day * 86400.0
                jd = astro.unix_to_jd(t0 + np.arange(NSAMP) * STEP)
                ch = DayChunk(
                    day=day, t0=t0, norads=np.zeros(0, np.int64),
                    P=np.zeros((0, NSAMP, 3), np.float32), V=np.zeros((0, NSAMP, 3), np.float32),
                    epoch=np.zeros(0), ok=np.zeros(0, bool), sun=astro.sun_ecef_array(jd),
                )
            missing = [n for n in norads if n not in ch.index]
            if missing:
                found, P, V, ep, ok = self._compute(day, missing)
                # Remember satellites with no elements at all so we do not retry.
                absent = sorted(set(missing) - set(found.tolist()))
                if absent:
                    found = np.concatenate([found, np.array(absent, np.int64)])
                    P = np.concatenate([P, np.zeros((len(absent), NSAMP, 3), np.float32)])
                    V = np.concatenate([V, np.zeros((len(absent), NSAMP, 3), np.float32)])
                    ep = np.concatenate([ep, np.zeros(len(absent))])
                    ok = np.concatenate([ok, np.zeros(len(absent), bool)])
                base = len(ch.norads)
                ch.norads = np.concatenate([ch.norads, found])
                ch.P = np.concatenate([ch.P, P])
                ch.V = np.concatenate([ch.V, V])
                ch.epoch = np.concatenate([ch.epoch, ep])
                ch.ok = np.concatenate([ch.ok, ok])
                for i, n in enumerate(found.tolist()):
                    ch.index[n] = base + i
            self.cache[day] = ch
            self.cache.move_to_end(day)
            self._evict(keep=day)
            return ch

    def chunks_for(self, t_start: float, t_end: float, norads):
        """Yield (chunk, k0, k1) sample-index ranges covering [t_start, t_end]."""
        d0 = int(math.floor(t_start / 86400.0))
        d1 = int(math.floor((t_end - 1e-6) / 86400.0))
        for d in range(d0, d1 + 1):
            ch = self.chunk(d, norads)
            a = max(t_start, ch.t0)
            b = min(t_end, ch.t0 + 86400.0)
            yield ch, a, b

    def _evict(self, keep: int) -> None:
        total = sum(c.nbytes for c in self.cache.values())
        while total > self.cache_bytes and len(self.cache) > 1:
            day, ch = next(iter(self.cache.items()))
            if day == keep:
                self.cache.move_to_end(day)
                continue
            self.cache.pop(day)
            total -= ch.nbytes

    def stats(self) -> dict:
        with self.lock:
            return {
                "days": sorted(self.cache.keys()),
                "bytes": int(sum(c.nbytes for c in self.cache.values())),
                "satellites": {d: int(len(c.norads)) for d, c in self.cache.items()},
            }


@np.errstate(invalid="ignore")
def interp_states(ch: DayChunk, rows: np.ndarray, times: np.ndarray):
    """Vectorised Hermite interpolation for many rows at the same times (Python side)."""
    s = (times - ch.t0) / STEP
    k = np.clip(np.floor(s).astype(np.int64), 0, NSAMP - 2)
    u = (s - k)[None, :, None]
    p0 = ch.P[rows][:, k].astype(np.float64)
    p1 = ch.P[rows][:, k + 1].astype(np.float64)
    v0 = ch.V[rows][:, k].astype(np.float64)
    v1 = ch.V[rows][:, k + 1].astype(np.float64)
    h = float(STEP)
    u2 = u * u
    u3 = u2 * u
    pos = (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * h * v0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * h * v1
    vel = ((6 * u2 - 6 * u) * p0 + (3 * u2 - 4 * u + 1) * h * v0 + (-6 * u2 + 6 * u) * p1 + (3 * u2 - 2 * u) * h * v1) / h
    return pos, vel
