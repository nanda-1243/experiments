"""HTTP API (FastAPI)."""

from __future__ import annotations

import logging
import math
import threading
import time
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Any

import h3
import numpy as np
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from . import astro, auth, config, ingest
from .ephem import interp_states
from .service import Service, ecef_to_geodetic_np
from .store import Store

log = logging.getLogger("rssa.api")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

STATE: dict[str, Any] = {}


def _svc() -> Service:
    svc = STATE.get("service")
    if svc is None:
        raise HTTPException(503, "service starting")
    return svc


def _warmup(svc: Service) -> None:
    """Compile kernels and precompute today's ephemeris in the background."""
    try:
        now = time.time()
        svc.passes({"type": "circle", "center": [0.0, 0.0], "radius_km": 10}, now, now + 3600)
        svc.freshness(now - 3600, now, lookback_h=1, lookahead_h=0, res=2)
        # Pre-compute ephemeris for the default population around today.
        norads = sorted({svc.assets[i].norad for i in svc.select_assets()})
        today = int(now // 86400)
        for d in (today, today + 1, today - 1, today + 2, today - 2, today + 3, today - 3):
            svc.ephem.chunk(d, norads)
        log.info("warm-up complete")
    except Exception as exc:  # noqa: BLE001
        log.warning("warm-up failed: %s", exc)


@asynccontextmanager
async def lifespan(app: FastAPI):
    if not config.DB_PATH.exists() and config.SEED_DB and config.SEED_DB.exists():
        import shutil

        log.info("seeding database from %s", config.SEED_DB)
        shutil.copyfile(config.SEED_DB, config.DB_PATH)
    store = Store(config.DB_PATH)
    STATE["store"] = store
    if store.stats()["gp_rows"] == 0:
        log.info("empty database: downloading CelesTrak data (first run)")
        ingest.refresh_satcat(store)
        ingest.refresh_gp(store)
    svc = Service(store)
    STATE["service"] = svc
    refresher = ingest.Refresher(store, on_update=svc.on_new_elements)
    STATE["refresher"] = refresher
    if config.AUTO_REFRESH:
        refresher.start()
    threading.Thread(target=_warmup, args=(svc,), daemon=True).start()
    yield
    refresher.stop_event.set()
    svc.ephem.shutdown()


app = FastAPI(title="RSSA — reverse space situational awareness", lifespan=lifespan)
app.add_middleware(GZipMiddleware, minimum_size=2048)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
# Optional login (see rssa/auth.py); a no-op unless RSSA_AUTH_USER and a password are set.
AUTH = auth.load_config()
app.add_middleware(auth.AuthMiddleware, config=AUTH)
app.include_router(auth.make_router(AUTH))


@app.get("/api/health")
def health():
    return {"ok": True, "ready": "service" in STATE}


@app.exception_handler(ValueError)
async def _value_error(_: Request, exc: ValueError):
    return JSONResponse({"detail": str(exc)}, status_code=400)


# ------------------------------------------------------------------ models
class Filters(BaseModel):
    classes: list[str] = Field(default_factory=lambda: ["imaging"])
    asset_keys: list[str] | None = None
    norads: list[int] | None = None
    include_estimated: bool = True


class PassesReq(Filters):
    aoi: dict
    start: float
    end: float


class FreshReq(Filters):
    view_start: float
    view_end: float
    mode: str = "last"
    lookback_h: float = 72.0
    lookahead_h: float = 72.0
    res: int = 3
    bbox: list[float] | None = None
    types: list[str] | None = None
    cap_off_nadir: float | None = None
    min_el: float | None = None
    sun_min: float = 10.0
    require_daylight: bool = True


class TilesReq(FreshReq):
    tiles: list[str]


class CellReq(FreshReq):
    h3: str
    t: float
    limit: int = 8


class SkyReq(BaseModel):
    norad: int
    start: float
    end: float
    lon: float
    lat: float
    step: float = 5.0


# ---------------------------------------------------------------- endpoints
@app.get("/api/status")
def status():
    store: Store = STATE["store"]
    svc = _svc()
    refresher: ingest.Refresher = STATE["refresher"]
    hist = [
        {"source": s, "started": a.isoformat() + "Z" if a else None,
         "finished": b.isoformat() + "Z" if b else None, "rows": r, "new": n,
         "status": st, "message": m}
        for s, a, b, r, n, st, m in store.fetch_history(12)
    ]
    return {
        "server_time": time.time(),
        "store": store.stats(),
        "service": svc.status(),
        "fetches": hist,
        "refresh_hours": config.REFRESH_HOURS,
        "auto_refresh": config.AUTO_REFRESH,
        "spacetrack": ingest.backfill_state(),
        "last_refresh_result": refresher.last_result,
    }


@app.get("/api/satellites")
def satellites(request: Request):
    svc = _svc()
    etag = f'W/"sats-{svc.version}"'
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304)
    return JSONResponse({"version": svc.version, "satellites": svc.sat_json},
                        headers={"ETag": etag, "Cache-Control": "no-cache"})


@app.get("/api/satellite/{norad}")
def satellite(norad: int):
    svc = _svc()
    sat = svc.sats.get(norad)
    if not sat:
        raise HTTPException(404, "unknown satellite")
    hist = svc.store.gp_for(norad, 30)
    tle = None
    try:
        from sgp4.exporter import export_tle

        from .ephem import _elements_to_satrec

        rows = svc.store.elements_nearest([norad], datetime.now(timezone.utc).replace(tzinfo=None))
        if rows:
            sr = _elements_to_satrec(rows[0])
            sr.classification = "U"
            sr.intldesg = (sat.get("cospar") or "")[2:].replace("-", "")
            tle = list(export_tle(sr))
    except Exception as exc:  # noqa: BLE001
        log.debug("TLE export failed for %s: %s", norad, exc)
    return {
        **sat,
        "tle": tle,
        "element_history": [
            {"epoch": e.isoformat() + "Z", "mean_motion": mm, "eccentricity": ec,
             "inclination": i, "raan": ra, "arg_perigee": ap, "mean_anomaly": ma,
             "bstar": bs, "source": src, "fetched": f.isoformat() + "Z" if f else None}
            for e, mm, ec, i, ra, ap, ma, bs, src, f in hist
        ],
    }


def _maybe_backfill(svc: Service, norads: list[int], start: float, end: float) -> str | None:
    if not norads:
        return None
    oldest, _ = svc.store.epoch_range(norads)
    if oldest is None:
        return None
    oldest_u = oldest.replace(tzinfo=timezone.utc).timestamp()
    if start >= oldest_u - 3 * 86400:
        return None
    if not ingest.spacetrack_enabled():
        return ("Requested range starts before the oldest stored element set; positions there "
                "are extrapolated (see TLE age). Set SPACETRACK_USER/SPACETRACK_PASS to backfill.")
    s = datetime.fromtimestamp(start, tz=timezone.utc).replace(tzinfo=None)
    e = datetime.fromtimestamp(min(end, oldest_u), tz=timezone.utc).replace(tzinfo=None)

    def run():
        res = ingest.backfill_history(svc.store, norads, s, e)
        if res.get("status") == "ok" and res.get("new"):
            svc.ephem.invalidate()

    threading.Thread(target=run, daemon=True).start()
    return "Backfilling historical element sets from Space-Track; rerun the search shortly."


@app.post("/api/passes")
async def passes(req: PassesReq):
    svc = _svc()
    res = await run_in_threadpool(
        svc.passes, req.aoi, req.start, req.end, req.classes, req.asset_keys, req.norads,
        req.include_estimated,
    )
    norads = sorted(set(res["passes"].get("norad", []))) if res["count"] else []
    note = _maybe_backfill(svc, norads, req.start, req.end)
    if note:
        res["note"] = note
    return res


@app.post("/api/freshness")
async def freshness(req: FreshReq):
    svc = _svc()
    bbox = tuple(req.bbox) if req.bbox else None
    buf = await run_in_threadpool(
        svc.freshness, req.view_start, req.view_end, req.lookback_h, req.lookahead_h, req.res, bbox,
        req.classes, req.asset_keys, req.norads, req.include_estimated, req.cap_off_nadir,
        req.min_el, req.sun_min, req.require_daylight, req.mode, req.types,
    )
    return Response(buf, media_type="application/octet-stream")


@app.post("/api/freshness/tiles")
async def freshness_tiles(req: TilesReq):
    """Level-of-detail freshness: bitsets for the children of each requested H3 tile."""
    svc = _svc()
    buf = await run_in_threadpool(
        svc.freshness_tiles, req.tiles, req.view_start, req.view_end, req.lookback_h,
        req.lookahead_h, req.classes, req.asset_keys, req.norads, req.include_estimated,
        req.cap_off_nadir, req.min_el, req.sun_min, req.require_daylight, req.mode, req.types,
    )
    return Response(buf, media_type="application/octet-stream")


@app.post("/api/freshness/cell")
async def freshness_cell(req: CellReq):
    """Exact capture opportunities for one H3 cell around time ``t``."""
    svc = _svc()
    if not h3.is_valid_cell(req.h3):
        raise HTTPException(400, "invalid H3 cell")
    poly = [[lo, la] for la, lo in h3.cell_to_boundary(req.h3)]
    start = req.t - req.lookback_h * 3600
    end = req.t + req.lookahead_h * 3600
    res = await run_in_threadpool(
        svc.passes, {"type": "polygon", "coordinates": poly}, start, end, req.classes,
        req.asset_keys, req.norads, req.include_estimated,
    )
    p = res["passes"]
    items = []
    types = set(req.types) if req.types else None
    for k in range(res["count"]):
        asset = p["asset"][k]
        norad = p["norad"][k]
        sat = svc.sats.get(norad, {})
        si = int(asset.split(":")[1])
        sensor = sat.get("sensors", [{}])[si] if sat else {}
        if types and sensor.get("type") not in types:
            continue
        if req.cap_off_nadir is not None and sensor.get("type") != "sar" and \
                (p["off_nadir_min"][k] or 0) > req.cap_off_nadir:
            continue
        if req.require_daylight and sensor.get("daylight") and (p["sun_el"][k] or -90) < req.sun_min:
            continue
        items.append({
            "asset": asset, "norad": norad, "name": sat.get("name"), "sensor": sensor.get("id"),
            "type": sensor.get("type"), "start": p["start"][k], "end": p["end"][k],
            "tca": p["tca"][k], "off_nadir": p["off_nadir_min"][k], "gsd_eff": p["gsd_eff"][k],
            "sun_el": p["sun_el"][k],
        })
    before = sorted([i for i in items if i["tca"] <= req.t], key=lambda i: -i["tca"])[: req.limit]
    after = sorted([i for i in items if i["tca"] > req.t], key=lambda i: i["tca"])[: req.limit]
    lat, lon = h3.cell_to_latlng(req.h3)
    return {
        "h3": req.h3, "center": [lon, lat], "boundary": poly, "t": req.t,
        "last": before, "next": after, "total_in_window": len(items),
        "area_km2": h3.cell_area(req.h3, unit="km^2"),
    }


@app.get("/api/tracks")
async def tracks(norads: str, start: float, end: float, step: float = 30.0):
    svc = _svc()
    ids = [int(x) for x in norads.split(",") if x.strip()][:25]
    return await run_in_threadpool(svc.tracks, ids, start, end, step)


@app.get("/api/positions")
async def positions(start: float, end: float, step: float = 60.0, classes: str = "imaging",
                    norads: str | None = None):
    svc = _svc()
    cls = tuple(c for c in classes.split(",") if c)
    ids = [int(x) for x in norads.split(",") if x.strip()] if norads else None
    buf = await run_in_threadpool(svc.positions, start, end, step, cls, ids)
    return Response(buf, media_type="application/octet-stream")


@app.post("/api/skytrack")
async def skytrack(req: SkyReq):
    """Azimuth / elevation of one satellite seen from a ground point (for sky plots)."""
    svc = _svc()

    def work():
        if req.end - req.start > 6 * 3600:
            raise ValueError("sky track limited to 6 hours")
        times = np.arange(req.start, req.end + 1e-6, max(1.0, req.step))
        la, lo = math.radians(req.lat), math.radians(req.lon)
        tgt = np.array(astro.geodetic_to_ecef(la, lo, 0.0))
        az_all, el_all, rng_all, t_all = [], [], [], []
        for ch, a, b in svc.ephem.chunks_for(req.start, req.end + 1, [req.norad]):
            m = (times >= a) & (times < b)
            row = ch.index.get(req.norad, -1)
            if not m.any() or row < 0:
                continue
            p, _ = interp_states(ch, np.array([row]), times[m])
            for k, tt in enumerate(times[m]):
                d = p[0, k] - tgt
                az, el, rng = astro.enu_az_el(la, lo, d[0], d[1], d[2])
                az_all.append(round(math.degrees(az), 2))
                el_all.append(round(math.degrees(el), 2))
                rng_all.append(round(rng, 1))
                t_all.append(float(tt))
        return {"t": t_all, "az": az_all, "el": el_all, "range": rng_all}

    return await run_in_threadpool(work)


@app.post("/api/refresh")
def refresh(force: bool = Query(False)):
    refresher: ingest.Refresher = STATE["refresher"]
    if refresher.lock.locked():
        return {"status": "busy"}
    if not force and not refresher.due("celestrak_gp", 2.0):
        return {"status": "skipped", "message": "CelesTrak data refreshed less than 2 h ago"}
    threading.Thread(target=refresher.refresh_now, kwargs={"force": True}, daemon=True).start()
    return {"status": "started"}


# ----------------------------------------------------------- static frontend
if config.FRONTEND_DIST.exists():
    app.mount("/assets", StaticFiles(directory=config.FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        f = config.FRONTEND_DIST / path
        if path and f.is_file():
            return FileResponse(f)
        return FileResponse(config.FRONTEND_DIST / "index.html")
