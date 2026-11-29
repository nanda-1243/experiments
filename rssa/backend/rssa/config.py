"""Runtime configuration, read from environment variables with sane defaults."""

from __future__ import annotations

import os
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
PACKAGE_DIR = Path(__file__).resolve().parent

DATA_DIR = Path(os.environ.get("RSSA_DATA_DIR", BACKEND_DIR / "data"))
DB_PATH = Path(os.environ.get("RSSA_DB", DATA_DIR / "rssa.duckdb"))
# Optional read-only seed database (e.g. baked into a container image at build time),
# copied to DB_PATH on first start so new instances skip the initial download.
SEED_DB = Path(os.environ["RSSA_SEED_DB"]) if os.environ.get("RSSA_SEED_DB") else None
FRONTEND_DIST = Path(
    os.environ.get("RSSA_FRONTEND_DIST", BACKEND_DIR.parent / "frontend" / "dist")
)

CELESTRAK_GP_URL = os.environ.get(
    "RSSA_GP_URL", "https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=csv"
)
CELESTRAK_SATCAT_URL = os.environ.get(
    "RSSA_SATCAT_URL", "https://celestrak.org/pub/satcat.csv"
)

# CelesTrak asks clients not to re-download the same data more than once per 2 h.
REFRESH_HOURS = max(2.0, float(os.environ.get("RSSA_REFRESH_HOURS", "4")))
AUTO_REFRESH = os.environ.get("RSSA_AUTO_REFRESH", "1") != "0"

SPACETRACK_USER = os.environ.get("SPACETRACK_USER")
SPACETRACK_PASS = os.environ.get("SPACETRACK_PASS")

# Ephemeris cache: sample spacing and maximum number of cached day chunks.
EPHEM_STEP_S = 60
EPHEM_CACHE_BYTES = int(float(os.environ.get("RSSA_EPHEM_CACHE_MB", "1500")) * 1e6)
WORKERS = int(os.environ.get("RSSA_WORKERS", str(max(1, (os.cpu_count() or 2)))))

DATA_DIR.mkdir(parents=True, exist_ok=True)
