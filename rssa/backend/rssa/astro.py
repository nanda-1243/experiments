"""Astrodynamics and Earth-geometry primitives.

Conventions
-----------
* Distances in km, angles in radians, times as Unix seconds (UTC) unless noted.
* ECEF means the Earth-fixed pseudo-body-fixed frame obtained from TEME by a
  GMST (IAU-82) rotation; polar motion is ignored (error of tens of metres).
* Scalar helpers are ``numba.njit`` so the heavy kernels can inline them.
"""

from __future__ import annotations

import math

import numpy as np
from numba import njit

WGS84_A = 6378.137
WGS84_F = 1.0 / 298.257223563
WGS84_B = WGS84_A * (1.0 - WGS84_F)
WGS84_E2 = WGS84_F * (2.0 - WGS84_F)
R_MEAN = 6371.0088
OMEGA_E = 7.292115146706979e-5  # rad/s
UNIX_JD0 = 2440587.5
DAY = 86400.0
TWO_PI = 2.0 * math.pi
DEG = math.pi / 180.0


def unix_to_jd(t):
    """Unix seconds -> Julian date (UTC used as UT1)."""
    return np.asarray(t, dtype=np.float64) / DAY + UNIX_JD0


@njit(cache=True)
def gmst_rad(jd: float) -> float:
    """Greenwich mean sidereal time, IAU-82 (Vallado eq. 3-47)."""
    t = (jd - 2451545.0) / 36525.0
    g = (
        67310.54841
        + (876600.0 * 3600.0 + 8640184.812866) * t
        + 0.093104 * t * t
        - 6.2e-6 * t * t * t
    )
    g = (g % 86400.0) / 240.0 * DEG
    g = g % TWO_PI
    if g < 0.0:
        g += TWO_PI
    return g


@njit(cache=True)
def gmst_array(jd: np.ndarray) -> np.ndarray:
    out = np.empty(jd.shape[0])
    for i in range(jd.shape[0]):
        out[i] = gmst_rad(jd[i])
    return out


def teme_to_ecef(r: np.ndarray, v: np.ndarray, jd: np.ndarray):
    """Rotate TEME position/velocity (..., T, 3) to ECEF for times ``jd`` (T,)."""
    g = gmst_array(np.ascontiguousarray(jd, dtype=np.float64))
    c = np.cos(g)
    s = np.sin(g)
    x = r[..., 0]
    y = r[..., 1]
    rx = c * x + s * y
    ry = -s * x + c * y
    rz = r[..., 2]
    vx = c * v[..., 0] + s * v[..., 1] + OMEGA_E * ry
    vy = -s * v[..., 0] + c * v[..., 1] - OMEGA_E * rx
    vz = v[..., 2]
    return np.stack([rx, ry, rz], axis=-1), np.stack([vx, vy, vz], axis=-1)


@njit(cache=True)
def geodetic_to_ecef(lat: float, lon: float, h: float):
    sl = math.sin(lat)
    n = WGS84_A / math.sqrt(1.0 - WGS84_E2 * sl * sl)
    cl = math.cos(lat)
    return (
        (n + h) * cl * math.cos(lon),
        (n + h) * cl * math.sin(lon),
        (n * (1.0 - WGS84_E2) + h) * sl,
    )


@njit(cache=True)
def ecef_to_geodetic(x: float, y: float, z: float):
    """Return (lat, lon, h) on WGS-84. Iterative, converges to < 1 mm."""
    lon = math.atan2(y, x)
    p = math.sqrt(x * x + y * y)
    if p < 1e-9:
        lat = math.copysign(math.pi / 2.0, z)
        return lat, lon, abs(z) - WGS84_B
    lat = math.atan2(z, p * (1.0 - WGS84_E2))
    h = 0.0
    for _ in range(6):
        sl = math.sin(lat)
        n = WGS84_A / math.sqrt(1.0 - WGS84_E2 * sl * sl)
        h = p / math.cos(lat) - n
        lat = math.atan2(z, p * (1.0 - WGS84_E2 * n / (n + h)))
    return lat, lon, h


@njit(cache=True)
def up_vector(lat: float, lon: float):
    cl = math.cos(lat)
    return cl * math.cos(lon), cl * math.sin(lon), math.sin(lat)


@njit(cache=True)
def sun_ecef_unit(jd: float):
    """Unit vector to the Sun in ECEF (Astronomical Almanac low precision, ~0.01 deg)."""
    n = jd - 2451545.0
    L = (280.460 + 0.9856474 * n) * DEG
    g = (357.528 + 0.9856003 * n) * DEG
    lam = L + (1.915 * math.sin(g) + 0.020 * math.sin(2.0 * g)) * DEG
    eps = (23.439 - 0.0000004 * n) * DEG
    xi = math.cos(lam)
    yi = math.cos(eps) * math.sin(lam)
    zi = math.sin(eps) * math.sin(lam)
    gm = gmst_rad(jd)
    c = math.cos(gm)
    s = math.sin(gm)
    return c * xi + s * yi, -s * xi + c * yi, zi


@njit(cache=True)
def sun_ecef_array(jd: np.ndarray) -> np.ndarray:
    out = np.empty((jd.shape[0], 3))
    for i in range(jd.shape[0]):
        x, y, z = sun_ecef_unit(jd[i])
        out[i, 0] = x
        out[i, 1] = y
        out[i, 2] = z
    return out


@njit(cache=True)
def enu_az_el(lat: float, lon: float, dx: float, dy: float, dz: float):
    """Azimuth (0=N, clockwise) and elevation of vector d seen from (lat, lon)."""
    sl = math.sin(lat)
    cl = math.cos(lat)
    so = math.sin(lon)
    co = math.cos(lon)
    e = -so * dx + co * dy
    n = -sl * co * dx - sl * so * dy + cl * dz
    u = cl * co * dx + cl * so * dy + sl * dz
    rng = math.sqrt(dx * dx + dy * dy + dz * dz)
    el = math.asin(max(-1.0, min(1.0, u / rng)))
    az = math.atan2(e, n)
    if az < 0.0:
        az += TWO_PI
    return az, el, rng


@njit(cache=True)
def reach_angle(off_nadir: float, r: float, re: float = R_MEAN) -> float:
    """Earth central angle from nadir to the ground point seen at ``off_nadir``.

    Clamped at the horizon if the angle looks past the limb.
    """
    s = r / re * math.sin(off_nadir)
    if s >= 1.0:
        return math.acos(re / r)
    return math.asin(s) - off_nadir


@njit(cache=True)
def off_nadir_for_incidence(inc: float, r: float, re: float = R_MEAN) -> float:
    """Off-nadir angle at the satellite that yields local incidence ``inc``."""
    return math.asin(min(1.0, re / r * math.sin(inc)))


@njit(cache=True)
def reach_for_elevation(el_min: float, r: float, re: float = R_MEAN) -> float:
    """Earth central angle where the satellite sits at elevation ``el_min``."""
    return math.acos(min(1.0, re * math.cos(el_min) / r)) - el_min


@njit(cache=True)
def off_nadir_for_ground_distance(d_km: float, r: float, re: float = R_MEAN) -> float:
    """Off-nadir angle that reaches a ground point ``d_km`` from nadir."""
    lam = d_km / re
    return math.atan2(re * math.sin(lam), r - re * math.cos(lam))


@njit(cache=True)
def hermite(p0x, p0y, p0z, v0x, v0y, v0z, p1x, p1y, p1z, v1x, v1y, v1z, s, h):
    """Cubic Hermite interpolation of position and velocity.

    ``s`` in [0, 1] is the fraction of the interval, ``h`` the interval length (s).
    Returns (px, py, pz, vx, vy, vz).
    """
    s2 = s * s
    s3 = s2 * s
    h00 = 2 * s3 - 3 * s2 + 1
    h10 = s3 - 2 * s2 + s
    h01 = -2 * s3 + 3 * s2
    h11 = s3 - s2
    d00 = 6 * s2 - 6 * s
    d10 = 3 * s2 - 4 * s + 1
    d01 = -6 * s2 + 6 * s
    d11 = 3 * s2 - 2 * s
    px = h00 * p0x + h10 * h * v0x + h01 * p1x + h11 * h * v1x
    py = h00 * p0y + h10 * h * v0y + h01 * p1y + h11 * h * v1y
    pz = h00 * p0z + h10 * h * v0z + h01 * p1z + h11 * h * v1z
    vx = (d00 * p0x + d10 * h * v0x + d01 * p1x + d11 * h * v1x) / h
    vy = (d00 * p0y + d10 * h * v0y + d01 * p1y + d11 * h * v1y) / h
    vz = (d00 * p0z + d10 * h * v0z + d01 * p1z + d11 * h * v1z) / h
    return px, py, pz, vx, vy, vz


def latlon_to_unit(lat_deg, lon_deg):
    lat = np.radians(np.asarray(lat_deg, dtype=np.float64))
    lon = np.radians(np.asarray(lon_deg, dtype=np.float64))
    cl = np.cos(lat)
    return np.stack([cl * np.cos(lon), cl * np.sin(lon), np.sin(lat)], axis=-1)
