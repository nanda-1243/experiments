"""Area-of-interest parsing and sampling."""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from . import astro


@dataclass
class AOI:
    kind: str
    lat: np.ndarray  # radians, sample points; index 0 is the centroid
    lon: np.ndarray
    pts: np.ndarray  # ECEF km on the ellipsoid
    ups: np.ndarray  # geodetic up unit vectors
    cen_unit: np.ndarray
    radius_rad: float  # max central angle from centroid to any sample
    area_km2: float
    polygon: list  # [[lon, lat], ...] closed ring, degrees (for display)
    centroid: tuple[float, float]  # (lon, lat) degrees


def _unwrap(lons: np.ndarray) -> np.ndarray:
    out = lons.copy()
    for i in range(1, len(out)):
        d = out[i] - out[i - 1]
        if d > 180:
            out[i:] -= 360
        elif d < -180:
            out[i:] += 360
    return out


def _point_in_poly(x: np.ndarray, y: np.ndarray, px: np.ndarray, py: np.ndarray) -> np.ndarray:
    inside = np.zeros(x.shape, bool)
    n = len(px)
    j = n - 1
    for i in range(n):
        xi, yi, xj, yj = px[i], py[i], px[j], py[j]
        cond = ((yi > y) != (yj > y)) & (x < (xj - xi) * (y - yi) / (yj - yi + 1e-300) + xi)
        inside ^= cond
        j = i
    return inside


def _spherical_area_km2(lons: np.ndarray, lats: np.ndarray) -> float:
    lam = np.radians(lons)
    phi = np.radians(lats)
    s = 0.0
    n = len(lam)
    for i in range(n):
        j = (i + 1) % n
        s += (lam[j] - lam[i]) * (2 + math.sin(phi[i]) + math.sin(phi[j]))
    return abs(s) * astro.R_MEAN**2 / 2.0


def _destination(lat: float, lon: float, bearing: float, dist_km: float) -> tuple[float, float]:
    d = dist_km / astro.R_MEAN
    la1 = math.radians(lat)
    lo1 = math.radians(lon)
    la2 = math.asin(math.sin(la1) * math.cos(d) + math.cos(la1) * math.sin(d) * math.cos(bearing))
    lo2 = lo1 + math.atan2(
        math.sin(bearing) * math.sin(d) * math.cos(la1), math.cos(d) - math.sin(la1) * math.sin(la2)
    )
    return math.degrees(la2), (math.degrees(lo2) + 540) % 360 - 180


def _finish(kind, lat_deg, lon_deg, polygon, area_km2) -> AOI:
    lat_deg = np.asarray(lat_deg, float)
    lon_deg = np.asarray(lon_deg, float)
    lat = np.radians(lat_deg)
    lon = np.radians(lon_deg)
    pts = np.array([astro.geodetic_to_ecef(a, o, 0.0) for a, o in zip(lat, lon)])
    ups = np.array([astro.up_vector(a, o) for a, o in zip(lat, lon)])
    units = astro.latlon_to_unit(lat_deg, lon_deg)
    cen = units[0]
    ang = np.arccos(np.clip(units @ cen, -1, 1))
    return AOI(
        kind=kind,
        lat=lat,
        lon=lon,
        pts=np.ascontiguousarray(pts),
        ups=np.ascontiguousarray(ups),
        cen_unit=np.ascontiguousarray(cen),
        radius_rad=float(ang.max()) if len(ang) else 0.0,
        area_km2=float(area_km2),
        polygon=polygon,
        centroid=(float(lon_deg[0]), float(lat_deg[0])),
    )


def circle(lon: float, lat: float, radius_km: float, max_points: int = 120) -> AOI:
    radius_km = max(0.0, float(radius_km))
    lats = [lat]
    lons = [lon]
    ring = []
    if radius_km > 0:
        rings = [(1.0, 32), (2 / 3, 20), (1 / 3, 10)]
        if radius_km > 200:
            rings += [(5 / 6, 26), (1 / 2, 16), (1 / 6, 6)]
        for frac, n in rings:
            for k in range(n):
                b = 2 * math.pi * k / n
                la, lo = _destination(lat, lon, b, radius_km * frac)
                lats.append(la)
                lons.append(lo)
        for k in range(65):
            b = 2 * math.pi * k / 64
            la, lo = _destination(lat, lon, b, radius_km)
            ring.append([lo, la])
    else:
        ring = [[lon, lat]]
    area = math.pi * radius_km**2
    return _finish("circle", lats[:max_points], lons[:max_points], ring, area)


def polygon(coords: list, max_points: int = 160) -> AOI:
    ring = [list(map(float, c[:2])) for c in coords]
    if len(ring) >= 2 and ring[0] == ring[-1]:
        ring = ring[:-1]
    if len(ring) < 3:
        raise ValueError("polygon needs at least 3 distinct vertices")
    lons = _unwrap(np.array([c[0] for c in ring]))
    lats = np.array([c[1] for c in ring])
    # Centroid on the sphere (mean of unit vectors) — robust for small/medium polygons.
    u = astro.latlon_to_unit(lats, lons).mean(axis=0)
    u /= np.linalg.norm(u)
    clat = math.degrees(math.asin(u[2]))
    clon = math.degrees(math.atan2(u[1], u[0]))
    # Bring centroid longitude next to the unwrapped ring.
    while clon - lons.mean() > 180:
        clon -= 360
    while clon - lons.mean() < -180:
        clon += 360
    # Vertices (and edge midpoints for long edges), capped.
    vx, vy = [], []
    n = len(lons)
    for i in range(n):
        j = (i + 1) % n
        vx.append(lons[i])
        vy.append(lats[i])
        seg = math.hypot((lons[j] - lons[i]) * math.cos(math.radians(lats[i])), lats[j] - lats[i])
        k = min(6, int(seg / 0.5))
        for m in range(1, k + 1):
            f = m / (k + 1)
            vx.append(lons[i] + f * (lons[j] - lons[i]))
            vy.append(lats[i] + f * (lats[j] - lats[i]))
    stride = max(1, len(vx) // 60)
    vx = vx[::stride]
    vy = vy[::stride]
    # Interior grid
    x0, x1 = lons.min(), lons.max()
    y0, y1 = lats.min(), lats.max()
    budget = max(10, max_points - 1 - len(vx))
    aspect = max(1e-6, (x1 - x0) * math.cos(math.radians((y0 + y1) / 2))) / max(1e-6, (y1 - y0))
    ny = max(2, int(math.sqrt(budget * 1.6 / aspect)))
    nx = max(2, int(ny * aspect))
    gx, gy = np.meshgrid(np.linspace(x0, x1, nx + 2)[1:-1], np.linspace(y0, y1, ny + 2)[1:-1])
    gx = gx.ravel()
    gy = gy.ravel()
    inside = _point_in_poly(gx, gy, lons, lats)
    gx = gx[inside][:budget]
    gy = gy[inside][:budget]
    all_lon = np.concatenate([[clon], vx, gx])
    all_lat = np.concatenate([[clat], vy, gy])
    all_lon = (all_lon + 540) % 360 - 180
    closed = [[float(a), float(b)] for a, b in zip(lons, lats)] + [[float(lons[0]), float(lats[0])]]
    area = _spherical_area_km2(lons, lats)
    return _finish("polygon", all_lat, all_lon, closed, area)


def parse(spec: dict) -> AOI:
    kind = spec.get("type")
    if kind == "circle":
        lon, lat = spec["center"]
        return circle(float(lon), float(lat), float(spec.get("radius_km", 0.0)))
    if kind in ("polygon", "rectangle"):
        coords = spec["coordinates"]
        if coords and isinstance(coords[0][0], (list, tuple)):
            coords = coords[0]
        return polygon(coords)
    if kind == "Feature":
        return parse(spec["geometry"])
    if kind == "Polygon":
        return polygon(spec["coordinates"][0])
    if kind == "Point":
        lon, lat = spec["coordinates"][:2]
        return circle(lon, lat, float(spec.get("radius_km", 0.0)))
    raise ValueError(f"unsupported AOI type: {kind!r}")
