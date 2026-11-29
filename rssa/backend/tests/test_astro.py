import math
from datetime import datetime, timezone

import numpy as np
import pytest
from sgp4.api import Satrec

from rssa import astro

ISS_L1 = "1 25544U 98067A   24079.50000000  .00016717  00000-0  30116-3 0  9993"
ISS_L2 = "2 25544  51.6416 247.4627 0006703 130.5360 325.0288 15.49815325443538"


def _unix(dt: datetime) -> float:
    return dt.replace(tzinfo=timezone.utc).timestamp()


def test_gmst_known_value():
    # Vallado example 3-5: 1992-08-20 12:14 UT1 -> GMST 152.578788 deg
    jd = 2448855.009722
    assert math.degrees(astro.gmst_rad(jd)) == pytest.approx(152.578788, abs=1e-3)


def test_geodetic_roundtrip():
    for lat, lon, h in [(0, 0, 0), (45, 120, 1.2), (-33.9, 151.2, 0.05), (89.9, -10, 500)]:
        x, y, z = astro.geodetic_to_ecef(math.radians(lat), math.radians(lon), h)
        la, lo, hh = astro.ecef_to_geodetic(x, y, z)
        assert math.degrees(la) == pytest.approx(lat, abs=1e-7)
        assert math.degrees(lo) == pytest.approx(lon, abs=1e-7)
        assert hh == pytest.approx(h, abs=1e-6)


def test_az_el_matches_skyfield():
    sf = pytest.importorskip("skyfield.api")
    ts = sf.load.timescale(builtin=True)
    sat_sf = sf.EarthSatellite(ISS_L1, ISS_L2, "ISS", ts)
    obs_lat, obs_lon = 40.0, -75.0
    topo = sf.wgs84.latlon(obs_lat, obs_lon, 0.0)

    sat = Satrec.twoline2rv(ISS_L1, ISS_L2)
    base = _unix(datetime(2024, 3, 20, 0, 0, 0))
    times = base + np.arange(0, 6 * 3600, 600.0)
    jd = astro.unix_to_jd(times)
    jd_i = np.floor(jd)
    e, r, v = sat.sgp4_array(jd_i, jd - jd_i)
    assert (e == 0).all()
    recef, _ = astro.teme_to_ecef(r, v, jd)
    ox, oy, oz = astro.geodetic_to_ecef(math.radians(obs_lat), math.radians(obs_lon), 0.0)
    for k, t in enumerate(times):
        dt = datetime.fromtimestamp(t, tz=timezone.utc)
        alt, az, dist = (sat_sf - topo).at(ts.from_datetime(dt)).altaz()
        az_m, el_m, rng = astro.enu_az_el(
            math.radians(obs_lat), math.radians(obs_lon),
            recef[k, 0] - ox, recef[k, 1] - oy, recef[k, 2] - oz,
        )
        assert math.degrees(el_m) == pytest.approx(alt.degrees, abs=0.05)
        assert rng == pytest.approx(dist.km, rel=2e-4)
        if alt.degrees > -60:
            d = (math.degrees(az_m) - az.degrees + 180) % 360 - 180
            assert abs(d) < 0.1


def test_sun_declination_at_solstice_and_equinox():
    jd = astro.unix_to_jd(_unix(datetime(2024, 6, 20, 20, 51)))
    x, y, z = astro.sun_ecef_unit(float(jd))
    assert math.degrees(math.asin(z)) == pytest.approx(23.44, abs=0.05)
    jd = astro.unix_to_jd(_unix(datetime(2024, 3, 20, 3, 6)))
    x, y, z = astro.sun_ecef_unit(float(jd))
    assert math.degrees(math.asin(z)) == pytest.approx(0.0, abs=0.05)


def test_subsolar_longitude_near_noon_utc():
    # At 12:00 UTC the subsolar longitude is within the equation of time (~4 deg) of 0.
    jd = astro.unix_to_jd(_unix(datetime(2024, 4, 15, 12, 0)))
    x, y, _ = astro.sun_ecef_unit(float(jd))
    assert abs(math.degrees(math.atan2(y, x))) < 4.5


def test_reach_angle_and_inverse():
    r = astro.R_MEAN + 617.0
    for eta_deg in (5, 20, 45):
        eta = math.radians(eta_deg)
        lam = astro.reach_angle(eta, r)
        d = lam * astro.R_MEAN
        assert astro.off_nadir_for_ground_distance(d, r) == pytest.approx(eta, abs=1e-9)
    # Looking past the limb clamps at the horizon.
    assert astro.reach_angle(math.radians(80), r) == pytest.approx(math.acos(astro.R_MEAN / r))


def test_hermite_reproduces_cubic():
    # Exact for a cubic trajectory.
    f = lambda t: (t**3 - 2 * t, 0.5 * t**2, 3.0 * t)
    fd = lambda t: (3 * t**2 - 2, t, 3.0)
    h = 60.0
    p0, v0, p1, v1 = f(0.0), fd(0.0), f(h), fd(h)
    for s in (0.0, 0.25, 0.5, 0.9, 1.0):
        out = astro.hermite(*p0, *v0, *p1, *v1, s, h)
        exp_p, exp_v = f(s * h), fd(s * h)
        assert out[:3] == pytest.approx(exp_p, rel=1e-9, abs=1e-6)
        assert out[3:] == pytest.approx(exp_v, rel=1e-9, abs=1e-6)
