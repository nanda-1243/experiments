"""DuckDB-backed store for orbital element history and the satellite catalogue."""

from __future__ import annotations

import threading
from datetime import datetime, timezone
from pathlib import Path

import duckdb
import numpy as np

GP_COLUMNS = [
    "OBJECT_NAME",
    "OBJECT_ID",
    "EPOCH",
    "MEAN_MOTION",
    "ECCENTRICITY",
    "INCLINATION",
    "RA_OF_ASC_NODE",
    "ARG_OF_PERICENTER",
    "MEAN_ANOMALY",
    "EPHEMERIS_TYPE",
    "CLASSIFICATION_TYPE",
    "NORAD_CAT_ID",
    "ELEMENT_SET_NO",
    "REV_AT_EPOCH",
    "BSTAR",
    "MEAN_MOTION_DOT",
    "MEAN_MOTION_DDOT",
]

SCHEMA = """
CREATE TABLE IF NOT EXISTS gp (
    norad_id INTEGER NOT NULL,
    epoch TIMESTAMP NOT NULL,
    object_name VARCHAR,
    object_id VARCHAR,
    mean_motion DOUBLE,
    eccentricity DOUBLE,
    inclination DOUBLE,
    ra_of_asc_node DOUBLE,
    arg_of_pericenter DOUBLE,
    mean_anomaly DOUBLE,
    ephemeris_type INTEGER,
    classification_type VARCHAR,
    element_set_no INTEGER,
    rev_at_epoch INTEGER,
    bstar DOUBLE,
    mean_motion_dot DOUBLE,
    mean_motion_ddot DOUBLE,
    source VARCHAR,
    fetched_at TIMESTAMP,
    PRIMARY KEY (norad_id, epoch)
);
CREATE TABLE IF NOT EXISTS satcat (
    norad_id INTEGER PRIMARY KEY,
    object_name VARCHAR,
    object_id VARCHAR,
    object_type VARCHAR,
    ops_status_code VARCHAR,
    owner VARCHAR,
    launch_date DATE,
    launch_site VARCHAR,
    decay_date DATE,
    period DOUBLE,
    inclination DOUBLE,
    apogee DOUBLE,
    perigee DOUBLE,
    rcs DOUBLE,
    data_status_code VARCHAR,
    orbit_center VARCHAR,
    orbit_type VARCHAR,
    fetched_at TIMESTAMP
);
CREATE TABLE IF NOT EXISTS active_set (
    norad_id INTEGER PRIMARY KEY,
    fetched_at TIMESTAMP
);
CREATE SEQUENCE IF NOT EXISTS fetch_log_seq;
CREATE TABLE IF NOT EXISTS fetch_log (
    id BIGINT DEFAULT nextval('fetch_log_seq'),
    source VARCHAR,
    started_at TIMESTAMP,
    finished_at TIMESTAMP,
    rows_total INTEGER,
    rows_new INTEGER,
    status VARCHAR,
    message VARCHAR
);
"""


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Store:
    """Thread-safe wrapper around a single DuckDB connection."""

    def __init__(self, path: Path | str):
        self.path = str(path)
        self.con = duckdb.connect(self.path)
        self.lock = threading.RLock()
        with self.lock:
            self.con.execute(SCHEMA)

    # ------------------------------------------------------------------ writes
    def insert_gp_csv(self, csv_path: str, source: str) -> tuple[int, int]:
        """Insert every element set in an OMM CSV file. Returns (total, new)."""
        now = utcnow()
        with self.lock:
            before = self.con.execute("SELECT count(*) FROM gp").fetchone()[0]
            self.con.execute(
                """
                CREATE OR REPLACE TEMP TABLE gp_in AS
                SELECT * FROM read_csv(?, header=true, all_varchar=true)
                """,
                [csv_path],
            )
            total = self.con.execute("SELECT count(*) FROM gp_in").fetchone()[0]
            self.con.execute(
                """
                INSERT OR IGNORE INTO gp
                SELECT
                    CAST(NORAD_CAT_ID AS INTEGER),
                    CAST(EPOCH AS TIMESTAMP),
                    OBJECT_NAME, OBJECT_ID,
                    CAST(MEAN_MOTION AS DOUBLE), CAST(ECCENTRICITY AS DOUBLE),
                    CAST(INCLINATION AS DOUBLE), CAST(RA_OF_ASC_NODE AS DOUBLE),
                    CAST(ARG_OF_PERICENTER AS DOUBLE), CAST(MEAN_ANOMALY AS DOUBLE),
                    TRY_CAST(EPHEMERIS_TYPE AS INTEGER), CLASSIFICATION_TYPE,
                    TRY_CAST(ELEMENT_SET_NO AS INTEGER), TRY_CAST(REV_AT_EPOCH AS INTEGER),
                    CAST(BSTAR AS DOUBLE), CAST(MEAN_MOTION_DOT AS DOUBLE),
                    CAST(MEAN_MOTION_DDOT AS DOUBLE),
                    ?, ?
                FROM gp_in
                WHERE NORAD_CAT_ID IS NOT NULL AND EPOCH IS NOT NULL
                """,
                [source, now],
            )
            after = self.con.execute("SELECT count(*) FROM gp").fetchone()[0]
            return int(total), int(after - before)

    def replace_active_set(self, csv_path: str) -> None:
        now = utcnow()
        with self.lock:
            self.con.execute("DELETE FROM active_set")
            self.con.execute(
                """
                INSERT OR IGNORE INTO active_set
                SELECT DISTINCT CAST(NORAD_CAT_ID AS INTEGER), ?
                FROM read_csv(?, header=true, all_varchar=true)
                WHERE NORAD_CAT_ID IS NOT NULL
                """,
                [now, csv_path],
            )

    def replace_satcat_csv(self, csv_path: str) -> int:
        now = utcnow()
        with self.lock:
            self.con.execute("DELETE FROM satcat")
            self.con.execute(
                """
                INSERT OR IGNORE INTO satcat
                SELECT
                    CAST(NORAD_CAT_ID AS INTEGER), OBJECT_NAME, OBJECT_ID, OBJECT_TYPE,
                    OPS_STATUS_CODE, OWNER, TRY_CAST(LAUNCH_DATE AS DATE), LAUNCH_SITE,
                    TRY_CAST(DECAY_DATE AS DATE), TRY_CAST(PERIOD AS DOUBLE),
                    TRY_CAST(INCLINATION AS DOUBLE), TRY_CAST(APOGEE AS DOUBLE),
                    TRY_CAST(PERIGEE AS DOUBLE), TRY_CAST(RCS AS DOUBLE),
                    DATA_STATUS_CODE, ORBIT_CENTER, ORBIT_TYPE, ?
                FROM read_csv(?, header=true, all_varchar=true)
                WHERE TRY_CAST(NORAD_CAT_ID AS INTEGER) IS NOT NULL
                """,
                [now, csv_path],
            )
            return self.con.execute("SELECT count(*) FROM satcat").fetchone()[0]

    def log_fetch(self, source, started, rows_total, rows_new, status, message=""):
        with self.lock:
            self.con.execute(
                "INSERT INTO fetch_log (source, started_at, finished_at, rows_total, rows_new, status, message)"
                " VALUES (?, ?, ?, ?, ?, ?, ?)",
                [source, started, utcnow(), rows_total, rows_new, status, message[:2000]],
            )

    # ------------------------------------------------------------------- reads
    def last_fetch(self, source: str, status: str = "ok"):
        with self.lock:
            row = self.con.execute(
                "SELECT max(finished_at) FROM fetch_log WHERE source = ? AND status = ?",
                [source, status],
            ).fetchone()
        return row[0] if row else None

    def fetch_history(self, limit: int = 20):
        with self.lock:
            return self.con.execute(
                "SELECT source, started_at, finished_at, rows_total, rows_new, status, message"
                " FROM fetch_log ORDER BY id DESC LIMIT ?",
                [limit],
            ).fetchall()

    def stats(self) -> dict:
        with self.lock:
            gp_rows, gp_sats, min_ep, max_ep = self.con.execute(
                "SELECT count(*), count(DISTINCT norad_id), min(epoch), max(epoch) FROM gp"
            ).fetchone()
            active = self.con.execute("SELECT count(*) FROM active_set").fetchone()[0]
            satcat = self.con.execute("SELECT count(*) FROM satcat").fetchone()[0]
        return {
            "gp_rows": gp_rows,
            "gp_satellites": gp_sats,
            "oldest_epoch": min_ep.isoformat() + "Z" if min_ep else None,
            "newest_epoch": max_ep.isoformat() + "Z" if max_ep else None,
            "active": active,
            "satcat": satcat,
        }

    def latest_elements(self):
        """Latest element set per active satellite joined with SATCAT metadata."""
        with self.lock:
            return self.con.execute(
                """
                WITH latest AS (
                    SELECT g.* FROM gp g JOIN active_set a USING (norad_id)
                    QUALIFY row_number() OVER (PARTITION BY g.norad_id ORDER BY g.epoch DESC) = 1
                )
                SELECT l.norad_id, l.object_name, l.object_id, l.epoch, l.mean_motion,
                       l.eccentricity, l.inclination, l.ra_of_asc_node, l.arg_of_pericenter,
                       l.mean_anomaly, l.bstar, l.mean_motion_dot, l.mean_motion_ddot,
                       l.element_set_no, l.rev_at_epoch, l.classification_type,
                       s.object_type, s.ops_status_code, s.owner, s.launch_date,
                       s.launch_site, s.period, s.apogee, s.perigee, s.rcs, s.orbit_type
                FROM latest l LEFT JOIN satcat s USING (norad_id)
                ORDER BY l.norad_id
                """
            ).fetchall()

    def elements_nearest(self, norad_ids: list[int], at: datetime):
        """For each satellite, the element set whose epoch is nearest ``at``."""
        if not norad_ids:
            return []
        with self.lock:
            self.con.execute("CREATE OR REPLACE TEMP TABLE want (norad_id INTEGER)")
            self.con.executemany("INSERT INTO want VALUES (?)", [[int(n)] for n in norad_ids])
            return self.con.execute(
                """
                SELECT g.norad_id, g.epoch, g.mean_motion, g.eccentricity, g.inclination,
                       g.ra_of_asc_node, g.arg_of_pericenter, g.mean_anomaly, g.bstar,
                       g.mean_motion_dot, g.mean_motion_ddot, g.object_id
                FROM gp g JOIN want w USING (norad_id)
                QUALIFY row_number() OVER (
                    PARTITION BY g.norad_id ORDER BY abs(epoch(g.epoch) - epoch(?::TIMESTAMP))
                ) = 1
                """,
                [at],
            ).fetchall()

    def epoch_range(self, norad_ids: list[int]):
        with self.lock:
            return self.con.execute(
                "SELECT min(epoch), max(epoch) FROM gp WHERE norad_id IN (SELECT unnest(?))",
                [list(map(int, norad_ids))],
            ).fetchone()

    def gp_for(self, norad_id: int, limit: int = 50):
        with self.lock:
            return self.con.execute(
                "SELECT epoch, mean_motion, eccentricity, inclination, ra_of_asc_node,"
                " arg_of_pericenter, mean_anomaly, bstar, source, fetched_at"
                " FROM gp WHERE norad_id = ? ORDER BY epoch DESC LIMIT ?",
                [norad_id, limit],
            ).fetchall()


def to_unix(ts) -> float:
    if isinstance(ts, datetime):
        if ts.tzinfo is None:
            ts = ts.replace(tzinfo=timezone.utc)
        return ts.timestamp()
    return float(ts)


__all__ = ["Store", "GP_COLUMNS", "utcnow", "to_unix", "np"]
