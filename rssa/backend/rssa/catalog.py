"""Satellite classification and sensor-catalogue matching."""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from pathlib import Path

import yaml

from .config import PACKAGE_DIR

CATALOG_PATH = PACKAGE_DIR / "data" / "sensors.yaml"

DAYLIGHT_TYPES = {"optical", "multispectral", "hyperspectral", "video", "atmospheric"}
SENSOR_TYPES = [
    "optical", "multispectral", "hyperspectral", "sar", "thermal", "video", "weather",
    "atmospheric", "microwave", "altimeter", "lidar", "rf", "recon", "unknown",
]

# Satellite classes. Only "imaging" is in the default population.
CLASS_PATTERNS: list[tuple[str, list[str]]] = [
    ("navigation", [
        r"^NAVSTAR", r"^GPS ", r"GLONASS", r"GALILEO", r"^GSAT0\d", r"^BEIDOU", r"^IRNSS",
        r"^NVS-", r"^QZS", r"MICHIBIKI", r"^CENTISPACE",
    ]),
    ("communications", [
        r"^STARLINK", r"^ONEWEB", r"^KUIPER", r"^QIANFAN", r"^HULIANWANG", r"^GUOWANG",
        r"^IRIDIUM", r"^GLOBALSTAR", r"^ORBCOMM", r"^O3B", r"^INTELSAT", r"^SES",
        r"^EUTELSAT", r"^TELESAT", r"^VIASAT", r"^INMARSAT", r"^ECHOSTAR", r"^DIRECTV",
        r"^SIRIUS", r"^SXM", r"^XM-", r"^GALAXY", r"^AMAZONAS", r"^HISPASAT", r"^ASTRA",
        r"^ARABSAT", r"^TURKSAT", r"^NILESAT", r"^YAMAL", r"^EXPRESS", r"^LUCH", r"^GONETS",
        r"^RASSVET", r"^TDRS", r"^TIANLIAN", r"^MUOS", r"^WGS", r"^AEHF", r"^MILSTAR",
        r"^SKYNET", r"^SYRACUSE", r"^SICRAL", r"^SPACEMOBILE", r"^BLUEBIRD", r"^LYNK",
        r"^SATELIOT", r"^TIANQI", r"^KINEIS", r"^ASTROCAST", r"^APSTAR", r"^ASIASAT",
        r"^CHINASAT", r"^ZHONGXING", r"^TIANTONG", r"^JCSAT", r"^KOREASAT", r"^OPTUS",
        r"^MEASAT", r"^THAICOM", r"^BSAT", r"^NSS", r"^ANIK", r"^NIMIQ", r"^TELSTAR",
        r"^HORIZONS", r"^YAHSAT", r"^AL YAH", r"^THURAYA", r"^ES'HAIL", r"^ARSAT",
        r"^HYLAS", r"^AMOS", r"^GSAT", r"^SDA", r"^PRAETORIAN", r"^SAUDICOMSAT",
        r"^CONNECTA", r"^TEVEL", r"^APRIZESAT", r"^SPACEBEE", r"^E-SPACE", r"^CUBESAT",
        r"^ABS", r"^KA-SAT", r"^JUPITER", r"^SKYTERRA", r"^ULTRA", r"^MEXSAT", r"^SATMEX",
        r"^TELKOM", r"^PALAPA", r"^BRISAT", r"^VINASAT", r"^LAOSAT", r"^ANGOSAT",
        r"^BANGABANDHU", r"^KAZSAT", r"^EXPRESS", r"^RADUGA", r"^MERIDIAN", r"^MOLNIYA",
        r"^BLAGOVEST", r"^TJS", r"^SHIJIAN-2[01]", r"^OTB",
    ]),
    ("station", [
        r"^ISS ", r"^CSS ", r"^SHENZHOU", r"^PROGRESS", r"^SOYUZ", r"^DRAGON", r"^CYGNUS",
        r"^TIANZHOU", r"^SZ-\d+ MODULE",
    ]),
    ("science", [
        r"^HST$", r"^HUBBLE", r"^NUSTAR", r"^FGRST", r"^SWIFT", r"^TESS$", r"^CHANDRA",
        r"^XMM", r"^INTEGRAL", r"^NEOWISE", r"^PUNCH", r"^HINODE", r"^SDO$", r"^IRIS$",
        r"^CALSPHERE", r"^LAGEOS", r"^LARES", r"^STARLETTE", r"^STELLA", r"^AJISAI",
        r"ETALON", r"^LARETS", r"^SWARM [ABC]$", r"^GRACE", r"^TIMED$", r"^SORCE$",
        r"^SCISAT", r"^EZIE", r"^TRACERS", r"^FORMOSAT 7", r"^COSMIC", r"^SPHEREX",
        r"^XRISM", r"^EINSTEIN", r"^SVOM", r"^IXPE", r"^ZHANGHENG", r"^STARLING",
    ]),
]


@dataclass
class Sensor:
    id: str
    type: str
    gsd: float | None = None
    gsd_ms: float | None = None
    swath: float | None = None
    for_deg: float | None = None
    inc_min: float | None = None
    inc_max: float | None = None
    look: str | None = None
    band: str | None = None
    min_el: float = 0.0
    daylight: bool = False
    est: bool = False
    bands: str | None = None

    def to_json(self) -> dict:
        return {
            "id": self.id,
            "type": self.type,
            "gsd": self.gsd,
            "gsd_ms": self.gsd_ms,
            "swath": self.swath,
            "for": self.for_deg,
            "inc": [self.inc_min, self.inc_max] if self.inc_min is not None else None,
            "look": self.look,
            "band": self.band,
            "min_el": self.min_el,
            "daylight": self.daylight,
            "estimated": self.est,
            "bands": self.bands,
        }


@dataclass
class Entry:
    name: str
    patterns: list[re.Pattern]
    operator: str | None
    country: str | None
    confidence: str
    notes: str | None
    sensors: list[Sensor] = field(default_factory=list)


def _sensor_from(d: dict) -> Sensor:
    typ = d.get("type", "unknown")
    inc = d.get("inc")
    return Sensor(
        id=str(d.get("id", typ)),
        type=typ,
        gsd=d.get("gsd"),
        gsd_ms=d.get("gsd_ms"),
        swath=d.get("swath"),
        for_deg=d.get("for"),
        inc_min=inc[0] if inc else None,
        inc_max=inc[1] if inc else None,
        look=d.get("look"),
        band=d.get("band"),
        min_el=float(d.get("min_el", 0.0) or 0.0),
        daylight=bool(d.get("daylight", typ in DAYLIGHT_TYPES)),
        est=bool(d.get("est", False)),
        bands=d.get("bands"),
    )


def load_catalog(path: Path = CATALOG_PATH) -> list[Entry]:
    raw = yaml.safe_load(path.read_text())
    out = []
    for e in raw:
        out.append(
            Entry(
                name=e["name"],
                patterns=[re.compile(p) for p in e["match"]],
                operator=e.get("operator"),
                country=e.get("country"),
                confidence=e.get("confidence", "medium"),
                notes=e.get("notes"),
                sensors=[_sensor_from(s) for s in e.get("sensors", [])],
            )
        )
    return out


_CLASS_RE = [(cls, re.compile("|".join(pats))) for cls, pats in CLASS_PATTERNS]


def orbit_regime(mean_motion: float, ecc: float) -> str:
    if mean_motion <= 0:
        return "unknown"
    period = 1440.0 / mean_motion
    a = (398600.4418 * (period * 60 / (2 * math.pi)) ** 2) ** (1 / 3)
    apo = a * (1 + ecc) - 6378.137
    peri = a * (1 - ecc) - 6378.137
    if ecc > 0.25:
        return "HEO"
    if 1300 < period < 1580 and ecc < 0.05:
        return "GEO"
    if apo < 2000:
        return "LEO"
    if peri > 2000 and apo < 35000:
        return "MEO"
    return "other"


def estimated_sensor(regime: str) -> Sensor:
    """Default sensor for a payload with no catalogue entry."""
    for_deg = {"LEO": 30.0, "MEO": 15.0, "HEO": 10.0, "GEO": 8.7}.get(regime, 30.0)
    return Sensor(id="unknown payload", type="unknown", for_deg=for_deg, est=True)


def classify(name: str, object_type: str | None, entries: list[Entry]):
    """Return (class, entry) for a satellite."""
    name_u = (name or "").upper()
    for e in entries:
        if any(p.search(name_u) for p in e.patterns):
            return "imaging", e
    for cls, rx in _CLASS_RE:
        if rx.search(name_u):
            return cls, None
    if object_type and object_type not in ("PAY", "UNK"):
        return "debris", None
    return "unknown", None


OWNERS = {
    "US": "United States", "CIS": "Russia (CIS)", "PRC": "China", "JPN": "Japan",
    "IND": "India", "FR": "France", "UK": "United Kingdom", "ESA": "ESA",
    "EUME": "EUMETSAT", "EUTE": "Eutelsat", "ITSO": "Intelsat", "SES": "SES",
    "GER": "Germany", "IT": "Italy", "CA": "Canada", "SKOR": "South Korea",
    "NKOR": "North Korea", "ISRA": "Israel", "ARGN": "Argentina", "BRAZ": "Brazil",
    "SPN": "Spain", "TURK": "Türkiye", "UAE": "UAE", "SAUD": "Saudi Arabia",
    "AUS": "Australia", "NOR": "Norway", "SWED": "Sweden", "FIN": "Finland",
    "NETH": "Netherlands", "LUXE": "Luxembourg", "IRAN": "Iran", "TWN": "Taiwan",
    "THAI": "Thailand", "INDO": "Indonesia", "MALA": "Malaysia", "SING": "Singapore",
    "VTNM": "Vietnam", "PAKI": "Pakistan", "KAZ": "Kazakhstan", "EGYP": "Egypt",
    "NIG": "Nigeria", "ALG": "Algeria", "MA": "Morocco", "MOR": "Morocco",
    "CHLE": "Chile", "PER": "Peru", "VENZ": "Venezuela", "MEX": "Mexico",
    "BEL": "Belgium", "POL": "Poland", "CZE": "Czechia", "DEN": "Denmark",
    "SWTZ": "Switzerland", "AB": "Arabsat", "GLOB": "Globalstar", "IRID": "Iridium",
    "ORB": "Orbcomm", "O3B": "O3b (SES)", "TBD": "To be determined", "PHL": "Philippines",
    "BGD": "Bangladesh", "UKR": "Ukraine", "BELA": "Belarus", "AZER": "Azerbaijan",
    "QAT": "Qatar", "KEN": "Kenya", "SAFR": "South Africa", "ETH": "Ethiopia",
    "RWA": "Rwanda", "GHA": "Ghana", "COL": "Colombia", "ECU": "Ecuador",
    "URY": "Uruguay", "BOL": "Bolivia", "NZ": "New Zealand", "GREC": "Greece",
    "HUN": "Hungary", "LTU": "Lithuania", "EST": "Estonia", "SVN": "Slovenia",
    "AUT": "Austria", "POR": "Portugal", "ROM": "Romania", "BUL": "Bulgaria",
    "IRAQ": "Iraq", "JOR": "Jordan", "KWT": "Kuwait", "OMAN": "Oman", "BHR": "Bahrain",
    "MNG": "Mongolia", "NPL": "Nepal", "LKA": "Sri Lanka", "KGZ": "Kyrgyzstan",
    "TMMC": "Turkmenistan", "ISS": "ISS partners", "NATO": "NATO", "IM": "Inmarsat",
    "RASC": "RascomStar", "SEAL": "Sea Launch", "CHBZ": "China/Brazil",
    "FRIT": "France/Italy", "ESRO": "ESRO", "STCT": "Singapore/Taiwan",
    "USBZ": "US/Brazil", "PRES": "China/ESA", "ITSO_": "Intelsat",
}


def owner_name(code: str | None) -> str | None:
    if not code:
        return None
    return OWNERS.get(code, code)
