"""Access computations checked against an independent brute-force evaluation."""

import math
import struct
import json

import h3
import numpy as np
import pytest
from sgp4.api import Satrec

from rssa import astro

T0 = 1795953600.0  # 2026-11-29T12:00:00Z (element sets in the fixture are from late Nov 2026)
DAY = 86400.0


def _satrec(service, norad):
    from rssa.ephem import _elements_to_satrec
    from datetime import datetime

    rows = service.store.elements_nearest([norad], datetime(2026, 11, 29, 12))
    return _elements_to_satrec(rows[0])


def _brute(service, norad, lat, lon, t0, t1, pred):
    """Return access intervals by 1 s evaluation of ``pred(geom) -> bool``."""
    sat = _satrec(service, norad)
    t = np.arange(t0, t1, 1.0)
    jd = astro.unix_to_jd(t)
    ji = np.floor(jd)
    e, r, v = sat.sgp4_array(ji, jd - ji)
    P, V = astro.teme_to_ecef(r, v, jd)
    la, lo = math.radians(lat), math.radians(lon)
    tgt = np.array(astro.geodetic_to_ecef(la, lo, 0.0))
    up = np.array(astro.up_vector(la, lo))
    d = tgt - P  # sat -> target
    rng = np.linalg.norm(d, axis=1)
    sin_el = -(d @ up) / rng
    el = np.arcsin(np.clip(sin_el, -1, 1))
    rs = np.linalg.norm(P, axis=1)
    on = np.arccos(np.clip(-(P * d).sum(1) / (rs * rng), -1, 1))
    right = np.cross(V, P)
    side = np.sign((d * right).sum(1))
    squint = np.abs((d * V).sum(1)) / (rng * np.linalg.norm(V, axis=1))
    ok = pred(dict(el=el, on=on, inc=np.pi / 2 - el, side=side, squint=squint))
    out = []
    i = 0
    while i < len(ok):
        if ok[i]:
            j = i
            while j + 1 < len(ok) and ok[j + 1]:
                j += 1
            out.append((t[i], t[j]))
            i = j + 1
        else:
            i += 1
    return out


def _service_intervals(service, norad, lat, lon, t0, t1, sensor=0):
    res = service.passes({"type": "circle", "center": [lon, lat], "radius_km": 0}, t0, t1,
                         asset_keys=[f"{norad}:{sensor}"])
    p = res["passes"]
    if not res["count"]:
        return [], p
    return list(zip(p["start"], p["end"])), p


def _match(a, b, tol):
    assert len(a) == len(b), (a, b)
    for (s1, e1), (s2, e2) in zip(a, b):
        assert abs(s1 - s2) <= tol and abs(e1 - e2) <= tol, ((s1, e1), (s2, e2))


@pytest.mark.parametrize("lat,lon", [(12.97, 77.59), (48.85, 2.35), (-33.9, 151.2)])
def test_agile_optical_matches_brute_force(service, lat, lon):
    # WorldView-3: 45 deg field of regard.
    norad = 40115
    ours, _ = _service_intervals(service, norad, lat, lon, T0, T0 + DAY)
    ref = _brute(service, norad, lat, lon, T0, T0 + DAY,
                 lambda g: (g["el"] > 0) & (g["on"] <= math.radians(45)))
    assert ref, "expected at least one opportunity per day for a 45 deg agile imager"
    _match(ours, ref, tol=2.0)


def test_fixed_swath_matches_brute_force(service):
    # Sentinel-2A: 290 km swath, nadir only -> off-nadir limit from the ground half-width.
    norad = 40697
    lat, lon = 45.0, 10.0
    ours, p = _service_intervals(service, norad, lat, lon, T0, T0 + 3 * DAY)

    def pred(g):
        # half swath 145 km -> off-nadir at ~790 km altitude
        r = astro.R_MEAN + 790.0
        lim = astro.off_nadir_for_ground_distance(145.0, r)
        return (g["el"] > 0) & (g["on"] <= lim + math.radians(0.15))

    ref = _brute(service, norad, lat, lon, T0, T0 + 3 * DAY, pred)
    assert len(ours) == len(ref)
    for (s1, e1), (s2, e2) in zip(ours, ref):
        assert abs((s1 + e1) / 2 - (s2 + e2) / 2) < 3.0
    assert all(c == 100.0 for c in p["swath_coverage"])


def test_sar_right_looking_with_squint(service):
    # Sentinel-1A: incidence 19-47 deg, right-looking, zero-Doppler +/- 10 deg squint.
    norad = 39634
    lat, lon = 52.0, 5.0
    ours, p = _service_intervals(service, norad, lat, lon, T0, T0 + 2 * DAY)
    ref = _brute(
        service, norad, lat, lon, T0, T0 + 2 * DAY,
        lambda g: (g["inc"] >= math.radians(19)) & (g["inc"] <= math.radians(47))
        & (g["side"] > 0) & (g["squint"] <= math.sin(math.radians(10))) & (g["el"] > 0),
    )
    _match(ours, ref, tol=2.0)
    assert set(p["look"]) <= {"right"}
    assert all(19 - 0.5 <= i <= 47 + 0.5 for i in p["incidence"])


def test_pass_metrics_consistent(service):
    res = service.passes({"type": "circle", "center": [2.35, 48.85], "radius_km": 25},
                         T0, T0 + DAY, asset_keys=["40115:0"])
    p = res["passes"]
    for k in range(res["count"]):
        assert p["start"][k] <= p["tca"][k] <= p["end"][k]
        assert 0 <= p["azimuth"][k] < 360
        assert p["elevation_max"][k] >= p["elevation"][k] - 0.5
        assert p["off_nadir_min"][k] <= p["off_nadir"][k] + 1e-6
        assert 0 <= p["coverage"][k] <= 100
        assert 0 <= p["local_solar_time"][k] < 24
        assert p["gsd_eff"][k] >= 0.31 - 1e-6
        assert p["altitude_km"][k] == pytest.approx(617, abs=25)


def test_classification(service):
    by_name = {s["name"]: s for s in service.sat_json}
    assert by_name["STARLINK-1008"]["class"] == "communications"
    wv3 = by_name["WORLDVIEW-3 (WV-3)"]
    assert wv3["class"] == "imaging" and wv3["spec_source"] == "catalog"
    assert [s["id"] for s in wv3["sensors"]] == ["WV-3 PAN/VNIR", "WV-3 SWIR"]
    assert by_name["GOES 18"]["sensors"][0]["for"] == pytest.approx(8.7)
    assert by_name["SENTINEL-1A"]["sensors"][0]["look"] == "right"


def _decode_fresh(buf):
    hl = struct.unpack("<I", buf[:4])[0]
    h = json.loads(buf[4:4 + hl])
    off = 4 + hl
    ids = np.frombuffer(buf, np.uint32, h["ncells"] * 2, off)
    off += h["ncells"] * 8
    bits = np.frombuffer(buf, np.uint8, h["ncells"] * h["nbytes"], off).reshape(h["ncells"], h["nbytes"])
    cells = [f"{(int(ids[2 * i]) << 32) | int(ids[2 * i + 1]):x}" for i in range(h["ncells"])]
    return h, cells, bits


def test_freshness_agrees_with_passes(service):
    lat, lon = 48.85, 2.35
    cell = h3.latlng_to_cell(lat, lon, 4)
    bbox = (lon - 1.5, lat - 1.0, lon + 1.5, lat + 1.0)
    buf = service.freshness(T0, T0 + DAY, lookback_h=0, lookahead_h=0, res=4, bbox=bbox,
                            asset_keys=["40115:0", "39634:0"], require_daylight=False, mode="last")
    h, cells, bits = _decode_fresh(buf)
    i = cells.index(cell)
    on = np.unpackbits(bits[i], bitorder="little")[: h["nbins"]]
    set_bins = set(np.nonzero(on)[0].tolist())
    # passes over the cell polygon
    poly = [[lo, la] for la, lo in h3.cell_to_boundary(cell)]
    res = service.passes({"type": "polygon", "coordinates": poly}, h["w0"], h["w1"],
                         asset_keys=["40115:0", "39634:0"])
    p = res["passes"]
    want = set()
    for s, e in zip(p["start"], p["end"]):
        for b in range(int((s - h["w0"]) // h["bin_sec"]), int((e - h["w0"]) // h["bin_sec"]) + 1):
            want.add(b)
    assert want, "expected some passes"
    # Every pass bin is flagged (freshness may be slightly more generous at the cell edge).
    missing = {b for b in want if not ({b - 1, b, b + 1} & set_bins)}
    assert not missing, (sorted(want), sorted(set_bins))
    extra = {b for b in set_bins if not ({b - 1, b, b + 1} & want)}
    assert not extra, (sorted(want), sorted(set_bins))


def _decode_tiles(buf):
    hl = struct.unpack("<I", buf[:4])[0]
    h = json.loads(buf[4:4 + hl])
    off = 4 + hl
    out = {}
    ids_off = off
    bits_off = off + h["ncells"] * 8
    for t in h["tiles"]:
        ids = np.frombuffer(buf, np.uint32, t["n"] * 2, ids_off)
        bits = np.frombuffer(buf, np.uint8, t["n"] * h["nbytes"], bits_off).reshape(t["n"], h["nbytes"])
        ids_off += t["n"] * 8
        bits_off += t["n"] * h["nbytes"]
        cells = [f"{(int(ids[2 * i]) << 32) | int(ids[2 * i + 1]):x}" for i in range(t["n"])]
        out[(t["tile"], t["k"])] = (cells, bits)
    return h, out


def test_freshness_tiles_match_grid(service):
    lat, lon = 48.85, 2.35
    keys = ["40115:0", "39634:0", "40697:0"]
    t1 = h3.latlng_to_cell(lat, lon, 1)
    t2 = h3.latlng_to_cell(lat, lon, 2)
    kw = dict(lookback_h=24, lookahead_h=0, asset_keys=keys, mode="last")
    h, tiles = _decode_tiles(service.freshness_tiles([f"{t1}:3", f"{t2}:2"], T0, T0 + DAY, **kw))
    assert {m["res"] for m in h["tiles"]} == {4}
    cells_a, bits_a = tiles[(t1, 3)]
    cells_b, bits_b = tiles[(t2, 2)]
    assert len(cells_a) == 343 and len(cells_b) == 49
    assert all(h3.get_resolution(c) == 4 for c in cells_a + cells_b)
    # Same cells computed through the gridded endpoint give identical bitsets.
    bbox = (lon - 6, lat - 4, lon + 6, lat + 4)
    hg, grid_cells, grid_bits = _decode_fresh(service.freshness(T0, T0 + DAY, res=4, bbox=bbox, **kw))
    assert hg["nbytes"] == h["nbytes"]
    gi = {c: i for i, c in enumerate(grid_cells)}
    common = [c for c in cells_a if c in gi]
    assert len(common) > 200
    for c in common:
        assert (bits_a[cells_a.index(c)] == grid_bits[gi[c]]).all()
    for c in cells_b:
        assert (bits_b[cells_b.index(c)] == bits_a[cells_a.index(c)]).all()
    assert bits_a.any()
    # Cached: a second request computes nothing.
    h2, _ = _decode_tiles(service.freshness_tiles([f"{t1}:3"], T0, T0 + DAY, **kw))
    assert h2["computed_cells"] == 0


def test_freshness_tiles_validation(service):
    with pytest.raises(ValueError):
        service.freshness_tiles(["not-a-cell:3"], T0, T0 + DAY)
    deep = h3.latlng_to_cell(0, 0, 8)
    with pytest.raises(ValueError):
        service.freshness_tiles([f"{deep}:2"], T0, T0 + DAY)
