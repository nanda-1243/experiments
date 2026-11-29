"""Download orbital elements and the satellite catalogue into the store.

Sources
-------
* CelesTrak GP data (``GROUP=active``) in OMM CSV form — safe for 6-digit
  catalogue numbers, unlike the legacy TLE format.
* CelesTrak SATCAT CSV for owner, launch date, object type and so on.
* Space-Track ``gp_history`` (optional, needs ``SPACETRACK_USER`` and
  ``SPACETRACK_PASS``) to backfill element sets older than the local history.

Every GP download is kept (``INSERT OR IGNORE`` on ``(norad_id, epoch)``), so the
local history grows each time the app refreshes.
"""

from __future__ import annotations

import logging
import threading
import time
from datetime import datetime, timedelta
from pathlib import Path

import httpx

from . import config
from .store import Store, utcnow

log = logging.getLogger("rssa.ingest")

RAW_DIR = config.DATA_DIR / "raw"
RAW_DIR.mkdir(parents=True, exist_ok=True)
USER_AGENT = "rssa/0.1 (reverse-SSA research tool)"


def _download(url: str, dest: Path, attempts: int = 4, timeout: float = 180.0) -> Path:
    last: Exception | None = None
    for i in range(attempts):
        try:
            with httpx.Client(timeout=timeout, headers={"User-Agent": USER_AGENT}, follow_redirects=True) as c:
                r = c.get(url)
                r.raise_for_status()
                body = r.content
                if len(body) < 200 or not body.lstrip().startswith(b"OBJECT_NAME"):
                    raise RuntimeError(f"unexpected response from {url}: {body[:200]!r}")
                tmp = dest.with_suffix(".part")
                tmp.write_bytes(body)
                tmp.replace(dest)
                return dest
        except Exception as exc:  # noqa: BLE001 - retried and re-raised below
            last = exc
            log.warning("download %s failed (attempt %d): %s", url, i + 1, exc)
            time.sleep(2 ** (i + 1))
    raise RuntimeError(f"download failed: {url}: {last}")


def _prune_raw(prefix: str, keep: int = 6) -> None:
    files = sorted(RAW_DIR.glob(f"{prefix}_*.csv"))
    for f in files[:-keep]:
        f.unlink(missing_ok=True)


def refresh_gp(store: Store) -> dict:
    started = utcnow()
    stamp = started.strftime("%Y%m%dT%H%M%S")
    try:
        path = _download(config.CELESTRAK_GP_URL, RAW_DIR / f"gp_{stamp}.csv")
        total, new = store.insert_gp_csv(str(path), "celestrak")
        store.replace_active_set(str(path))
        store.log_fetch("celestrak_gp", started, total, new, "ok")
        _prune_raw("gp")
        log.info("GP refresh: %d element sets, %d new", total, new)
        return {"source": "celestrak_gp", "rows": total, "new": new, "status": "ok"}
    except Exception as exc:  # noqa: BLE001
        store.log_fetch("celestrak_gp", started, 0, 0, "error", str(exc))
        log.error("GP refresh failed: %s", exc)
        return {"source": "celestrak_gp", "status": "error", "message": str(exc)}


def refresh_satcat(store: Store) -> dict:
    started = utcnow()
    stamp = started.strftime("%Y%m%dT%H%M%S")
    try:
        path = _download(config.CELESTRAK_SATCAT_URL, RAW_DIR / f"satcat_{stamp}.csv")
        n = store.replace_satcat_csv(str(path))
        store.log_fetch("celestrak_satcat", started, n, n, "ok")
        _prune_raw("satcat", keep=2)
        return {"source": "celestrak_satcat", "rows": n, "status": "ok"}
    except Exception as exc:  # noqa: BLE001
        store.log_fetch("celestrak_satcat", started, 0, 0, "error", str(exc))
        log.error("SATCAT refresh failed: %s", exc)
        return {"source": "celestrak_satcat", "status": "error", "message": str(exc)}


def import_local(store: Store, gp_csv: str | None = None, satcat_csv: str | None = None) -> None:
    """Load already-downloaded files (used for offline seeding and tests)."""
    started = utcnow()
    if gp_csv:
        total, new = store.insert_gp_csv(gp_csv, "local")
        store.replace_active_set(gp_csv)
        store.log_fetch("celestrak_gp", started, total, new, "ok", "local import")
    if satcat_csv:
        n = store.replace_satcat_csv(satcat_csv)
        store.log_fetch("celestrak_satcat", started, n, n, "ok", "local import")


# --------------------------------------------------------------- Space-Track
class SpaceTrack:
    BASE = "https://www.space-track.org"

    def __init__(self, user: str, password: str):
        self.user = user
        self.password = password
        self.client: httpx.Client | None = None
        self._calls: list[float] = []

    def _throttle(self) -> None:
        # Space-Track: < 30 requests / minute and < 300 / hour.
        now = time.time()
        self._calls = [t for t in self._calls if now - t < 3600]
        recent = [t for t in self._calls if now - t < 60]
        if len(recent) >= 25:
            time.sleep(60 - (now - recent[0]) + 1)
        if len(self._calls) >= 280:
            raise RuntimeError("Space-Track hourly request budget exhausted; try again later")
        self._calls.append(time.time())

    def login(self) -> None:
        self.client = httpx.Client(timeout=300.0, headers={"User-Agent": USER_AGENT})
        self._throttle()
        r = self.client.post(
            f"{self.BASE}/ajaxauth/login",
            data={"identity": self.user, "password": self.password},
        )
        r.raise_for_status()
        if "Failed" in r.text:
            raise RuntimeError("Space-Track login failed")

    def gp_history_csv(self, norad_ids: list[int], start: datetime, end: datetime, dest: Path) -> Path:
        assert self.client is not None
        ids = ",".join(str(i) for i in norad_ids)
        url = (
            f"{self.BASE}/basicspacedata/query/class/gp_history/NORAD_CAT_ID/{ids}"
            f"/EPOCH/{start:%Y-%m-%d}--{end:%Y-%m-%d}/orderby/NORAD_CAT_ID,EPOCH/format/csv"
        )
        self._throttle()
        r = self.client.get(url)
        r.raise_for_status()
        dest.write_bytes(r.content)
        return dest

    def close(self) -> None:
        if self.client:
            self.client.close()


_backfill_lock = threading.Lock()
_backfill_state: dict = {"running": False, "last": None}


def spacetrack_enabled() -> bool:
    return bool(config.SPACETRACK_USER and config.SPACETRACK_PASS)


def backfill_history(store: Store, norad_ids: list[int], start: datetime, end: datetime) -> dict:
    """Fetch gp_history for ``norad_ids`` between ``start`` and ``end``."""
    if not spacetrack_enabled():
        return {"status": "disabled"}
    if not _backfill_lock.acquire(blocking=False):
        return {"status": "busy"}
    started = utcnow()
    _backfill_state["running"] = True
    total_rows = total_new = 0
    result: dict = {"status": "error", "message": "not started"}
    try:
        st = SpaceTrack(config.SPACETRACK_USER, config.SPACETRACK_PASS)
        st.login()
        try:
            for i in range(0, len(norad_ids), 300):
                chunk = norad_ids[i : i + 300]
                dest = RAW_DIR / f"sthist_{started:%Y%m%dT%H%M%S}_{i}.csv"
                st.gp_history_csv(chunk, start - timedelta(days=2), end + timedelta(days=2), dest)
                if dest.stat().st_size > 100:
                    rows, new = store.insert_gp_csv(str(dest), "spacetrack")
                    total_rows += rows
                    total_new += new
                dest.unlink(missing_ok=True)
        finally:
            st.close()
        store.log_fetch("spacetrack_history", started, total_rows, total_new, "ok",
                        f"{start:%Y-%m-%d}..{end:%Y-%m-%d} for {len(norad_ids)} sats")
        result = {"status": "ok", "rows": total_rows, "new": total_new}
    except Exception as exc:  # noqa: BLE001
        store.log_fetch("spacetrack_history", started, total_rows, total_new, "error", str(exc))
        result = {"status": "error", "message": str(exc)}
    finally:
        _backfill_state["running"] = False
        _backfill_state["last"] = result
        _backfill_lock.release()
    return result


def backfill_state() -> dict:
    return {"enabled": spacetrack_enabled(), **_backfill_state}


# --------------------------------------------------------------- scheduler
class Refresher(threading.Thread):
    """Background thread that keeps GP data and SATCAT current."""

    def __init__(self, store: Store, on_update=None):
        super().__init__(daemon=True, name="rssa-refresher")
        self.store = store
        self.on_update = on_update
        self.stop_event = threading.Event()
        self.lock = threading.Lock()
        self.last_result: dict | None = None

    def due(self, source: str, hours: float) -> bool:
        last = self.store.last_fetch(source)
        return last is None or utcnow() - last > timedelta(hours=hours)

    def refresh_now(self, force: bool = False) -> dict:
        with self.lock:
            out = {}
            if force or self.due("celestrak_satcat", 24):
                out["satcat"] = refresh_satcat(self.store)
            if force or self.due("celestrak_gp", config.REFRESH_HOURS):
                out["gp"] = refresh_gp(self.store)
                if out["gp"].get("status") == "ok" and self.on_update:
                    self.on_update()
            self.last_result = out
            return out

    def run(self) -> None:
        while not self.stop_event.is_set():
            try:
                self.refresh_now()
            except Exception as exc:  # noqa: BLE001
                log.exception("refresh loop error: %s", exc)
            self.stop_event.wait(600)
