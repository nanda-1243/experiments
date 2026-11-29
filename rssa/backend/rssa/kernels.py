"""Numba kernels for access ("could capture") computations.

Asset = one sensor on one satellite. Per-asset parameter arrays:

    rows      row index of the satellite in the day chunk (-1 = unavailable)
    kind      0 = cone (field of regard / fixed swath), 1 = SAR annulus
    for_rad   max off-nadir (rad); < 0 means "fixed swath only"
    swath_h   half swath width (km)
    inc_min   SAR minimum incidence (rad)
    inc_max   SAR maximum incidence (rad)
    look      SAR look side: 0 both, 1 right, -1 left
    min_el    minimum elevation of the satellite seen from the target (rad)
    daylight  1 if the sensor needs the target in daylight (freshness only)
"""

from __future__ import annotations

import math

import numpy as np
from numba import njit, prange

from .astro import (
    R_MEAN,
    ecef_to_geodetic,
    enu_az_el,
    hermite,
    off_nadir_for_ground_distance,
    off_nadir_for_incidence,
    reach_angle,
    reach_for_elevation,
    sun_ecef_unit,
)

KIND_CONE = 0
KIND_SAR = 1
UNIX_JD0 = 2440587.5
HALF_PI = math.pi / 2.0


@njit(cache=True, inline="always")
def state_at(P, V, row, t, t0, step):
    s = (t - t0) / step
    k = int(math.floor(s))
    kmax = P.shape[1] - 2
    if k < 0:
        k = 0
    elif k > kmax:
        k = kmax
    u = s - k
    return hermite(
        P[row, k, 0], P[row, k, 1], P[row, k, 2],
        V[row, k, 0], V[row, k, 1], V[row, k, 2],
        P[row, k + 1, 0], P[row, k + 1, 1], P[row, k + 1, 2],
        V[row, k + 1, 0], V[row, k + 1, 1], V[row, k + 1, 2],
        u, step,
    )


@njit(cache=True)
def far_near_reach(kind, for_rad, swath_h, inc_min, inc_max, min_el, r, cap_for):
    """Earth central angles (far, near) bounding the accessible ground region."""
    el_lim = reach_for_elevation(min_el, r)
    if kind == KIND_SAR:
        far = inc_max - off_nadir_for_incidence(inc_max, r)
        near = inc_min - off_nadir_for_incidence(inc_min, r)
        if far > el_lim:
            far = el_lim
        return far, near
    if for_rad >= 0.0:
        lim = for_rad
    else:
        lim = off_nadir_for_ground_distance(swath_h, r)
    if cap_for >= 0.0 and cap_for < lim:
        lim = cap_for
    far = reach_angle(lim, r)
    if far > el_lim:
        far = el_lim
    return far, 0.0


@njit(cache=True)
def point_access(sx, sy, sz, vx, vy, vz, px, py, pz, ux, uy, uz,
                 kind, for_rad, swath_h, inc_min, inc_max, look, min_el, squint):
    dx = px - sx
    dy = py - sy
    dz = pz - sz
    rng = math.sqrt(dx * dx + dy * dy + dz * dz)
    sin_el = -(dx * ux + dy * uy + dz * uz) / rng
    if sin_el <= math.sin(min_el) or sin_el <= 0.0:
        return False
    r = math.sqrt(sx * sx + sy * sy + sz * sz)
    if kind == KIND_SAR:
        inc = HALF_PI - math.asin(min(1.0, sin_el))
        if inc < inc_min or inc > inc_max:
            return False
        # SAR images near broadside (zero Doppler): limit the squint angle.
        vn = math.sqrt(vx * vx + vy * vy + vz * vz)
        if vn > 0.0 and abs(dx * vx + dy * vy + dz * vz) > math.sin(squint) * rng * vn:
            return False
        if look != 0:
            # right = v x r
            rx = vy * sz - vz * sy
            ry = vz * sx - vx * sz
            rz = vx * sy - vy * sx
            side = dx * rx + dy * ry + dz * rz
            if look == 1 and side < 0.0:
                return False
            if look == -1 and side > 0.0:
                return False
        return True
    cos_eta = -(sx * dx + sy * dy + sz * dz) / (r * rng)
    if cos_eta > 1.0:
        cos_eta = 1.0
    eta = math.acos(cos_eta)
    lim = for_rad if for_rad >= 0.0 else off_nadir_for_ground_distance(swath_h, r)
    return eta <= lim


@njit(cache=True)
def any_access(P, V, row, t, t0, step, pts, ups, kind, for_rad, swath_h, inc_min, inc_max, look,
               min_el, squint):
    sx, sy, sz, vx, vy, vz = state_at(P, V, row, t, t0, step)
    for j in range(pts.shape[0]):
        if point_access(sx, sy, sz, vx, vy, vz, pts[j, 0], pts[j, 1], pts[j, 2],
                        ups[j, 0], ups[j, 1], ups[j, 2],
                        kind, for_rad, swath_h, inc_min, inc_max, look, min_el, squint):
            return True
    return False


@njit(cache=True, parallel=True)
def find_intervals(P, V, t0, step, ta, tb, rows, kind, for_rad, swath_h, inc_min, inc_max, look,
                   min_el, squint, pts, ups, cen_unit, aoi_rad, cap):
    """Access intervals over the AOI for every asset within [ta, tb].

    Returns (iv, n): iv[a, i] = (start, end, start_clipped, end_clipped).
    """
    A = rows.shape[0]
    iv = np.zeros((A, cap, 4))
    n = np.zeros(A, np.int64)
    k_a = int(math.floor((ta - t0) / step))
    k_b = int(math.ceil((tb - t0) / step))
    if k_a < 0:
        k_a = 0
    if k_b > P.shape[1] - 1:
        k_b = P.shape[1] - 1
    for a in prange(A):
        row = rows[a]
        if row < 0:
            continue
        in_pass = False
        t_start = 0.0
        clipped_start = 0.0
        cnt = 0
        for k in range(k_a, k_b):
            # Coarse test at both interval ends with margin for the motion between samples.
            cand = False
            for kk in (k, k + 1):
                sx = P[row, kk, 0]; sy = P[row, kk, 1]; sz = P[row, kk, 2]
                r = math.sqrt(sx * sx + sy * sy + sz * sz)
                if r < 1.0:
                    continue
                vv = math.sqrt(V[row, kk, 0] ** 2 + V[row, kk, 1] ** 2 + V[row, kk, 2] ** 2)
                far, near = far_near_reach(kind[a], for_rad[a], swath_h[a], inc_min[a], inc_max[a],
                                           min_el[a], r, -1.0)
                c = (sx * cen_unit[0] + sy * cen_unit[1] + sz * cen_unit[2]) / r
                if c > 1.0:
                    c = 1.0
                ang = math.acos(c)
                if ang <= far + aoi_rad + vv * step / r * 1.05 + 0.002:
                    cand = True
            if not cand:
                continue
            ka_t = t0 + k * step
            kb_t = ka_t + step
            lo = max(ka_t, ta)
            hi = min(kb_t, tb)
            if hi <= lo:
                continue
            # Fine step for this asset at this altitude.
            sx = P[row, k, 0]; sy = P[row, k, 1]; sz = P[row, k, 2]
            r = math.sqrt(sx * sx + sy * sy + sz * sz)
            far, near = far_near_reach(kind[a], for_rad[a], swath_h[a], inc_min[a], inc_max[a],
                                       min_el[a], r, -1.0)
            if kind[a] == KIND_SAR:
                half_len = (r - R_MEAN) * math.sin(squint[a])
            else:
                half_len = far * R_MEAN
            dt = 0.25 * (half_len + aoi_rad * R_MEAN) / 7.5
            if dt < 0.25:
                dt = 0.25
            if dt > 15.0:
                dt = 15.0
            nsub = int(math.ceil((hi - lo) / dt))
            prev_t = lo
            for i in range(nsub + 1):
                t = lo + (hi - lo) * i / nsub
                acc = any_access(P, V, row, t, t0, step, pts, ups, kind[a], for_rad[a], swath_h[a],
                                 inc_min[a], inc_max[a], look[a], min_el[a], squint[a])
                if acc and not in_pass:
                    if t <= ta + 1e-9:
                        t_start = ta
                        clipped_start = 1.0
                    else:
                        # bisection between prev_t (false) and t (true)
                        l = prev_t
                        h = t
                        for _ in range(12):
                            m = 0.5 * (l + h)
                            if any_access(P, V, row, m, t0, step, pts, ups, kind[a], for_rad[a],
                                          swath_h[a], inc_min[a], inc_max[a], look[a], min_el[a],
                                          squint[a]):
                                h = m
                            else:
                                l = m
                        t_start = h
                        clipped_start = 0.0
                    in_pass = True
                elif in_pass and not acc:
                    l = prev_t
                    h = t
                    for _ in range(12):
                        m = 0.5 * (l + h)
                        if any_access(P, V, row, m, t0, step, pts, ups, kind[a], for_rad[a],
                                      swath_h[a], inc_min[a], inc_max[a], look[a], min_el[a],
                                      squint[a]):
                            l = m
                        else:
                            h = m
                    if cnt < cap:
                        iv[a, cnt, 0] = t_start
                        iv[a, cnt, 1] = l
                        iv[a, cnt, 2] = clipped_start
                        iv[a, cnt, 3] = 0.0
                        cnt += 1
                    in_pass = False
                prev_t = t
        if in_pass and cnt < cap:
            iv[a, cnt, 0] = t_start
            iv[a, cnt, 1] = tb
            iv[a, cnt, 2] = clipped_start
            iv[a, cnt, 3] = 1.0
            cnt += 1
        n[a] = cnt
    return iv, n


NMET = 30
# metric column indices
M_TCA, M_ON_TCA, M_ON_MIN, M_EL_TCA, M_AZ_TCA, M_EL_MAX, M_AZ_START, M_EL_START, M_AZ_END, \
    M_EL_END, M_RANGE, M_ALT, M_INC, M_LOOK, M_ASC, M_HEADING, M_SUN_EL, M_SUN_AZ, M_LST, \
    M_COV_FOR, M_COV_SWATH, M_SUB_LAT, M_SUB_LON, M_INC_MIN, M_INC_MAX, M_RANGE_MIN, \
    M_ON_START, M_ON_END, M_GROUND_DIST, M_SPEED = range(NMET)


@njit(cache=True)
def _geom(sx, sy, sz, vx, vy, vz, px, py, pz, lat, lon):
    """(az, el, range, off_nadir, side) of target point from satellite state."""
    dx = sx - px
    dy = sy - py
    dz = sz - pz
    az, el, rng = enu_az_el(lat, lon, dx, dy, dz)
    r = math.sqrt(sx * sx + sy * sy + sz * sz)
    c = (sx * dx + sy * dy + sz * dz) / (r * rng)  # (S . (S - P)) / ...
    if c > 1.0:
        c = 1.0
    on = math.acos(c)
    rx = vy * sz - vz * sy
    ry = vz * sx - vx * sz
    rz = vx * sy - vy * sx
    side = -(dx * rx + dy * ry + dz * rz)
    return az, el, rng, on, side


@njit(cache=True)
def _range_to(P, V, row, t, t0, step, px, py, pz):
    s = state_at(P, V, row, t, t0, step)
    return math.sqrt((s[0] - px) ** 2 + (s[1] - py) ** 2 + (s[2] - pz) ** 2)


@njit(cache=True, parallel=True)
def pass_metrics(P, V, t0, step, asset_idx, starts, ends, rows, kind, for_rad, swath_h, inc_min,
                 inc_max, look, min_el, squint, pts, ups, lats, lons):
    """Metrics for each interval. Point 0 must be the AOI centroid."""
    N = asset_idx.shape[0]
    out = np.full((N, NMET), np.nan)
    Np = pts.shape[0]
    plat = lats[0]
    plon = lons[0]
    for i in prange(N):
        a = asset_idx[i]
        row = rows[a]
        ts = starts[i]
        te = ends[i]
        # --- TCA: minimum slant range to the centroid (golden-section search).
        gr = 0.6180339887498949
        lo = ts
        hi = te
        x1 = hi - gr * (hi - lo)
        x2 = lo + gr * (hi - lo)
        px0 = pts[0, 0]
        py0 = pts[0, 1]
        pz0 = pts[0, 2]
        f1 = _range_to(P, V, row, x1, t0, step, px0, py0, pz0)
        f2 = _range_to(P, V, row, x2, t0, step, px0, py0, pz0)
        for _ in range(40):
            if f1 < f2:
                hi = x2
                x2 = x1
                f2 = f1
                x1 = hi - gr * (hi - lo)
                f1 = _range_to(P, V, row, x1, t0, step, px0, py0, pz0)
            else:
                lo = x1
                x1 = x2
                f1 = f2
                x2 = lo + gr * (hi - lo)
                f2 = _range_to(P, V, row, x2, t0, step, px0, py0, pz0)
            if hi - lo < 0.01:
                break
        tca = 0.5 * (lo + hi)
        sx, sy, sz, vx, vy, vz = state_at(P, V, row, tca, t0, step)
        az, el, rng, on, side = _geom(sx, sy, sz, vx, vy, vz, pts[0, 0], pts[0, 1], pts[0, 2], plat, plon)
        slat, slon, salt = ecef_to_geodetic(sx, sy, sz)
        out[i, M_TCA] = tca
        out[i, M_ON_TCA] = on
        out[i, M_EL_TCA] = el
        out[i, M_AZ_TCA] = az
        out[i, M_RANGE] = rng
        out[i, M_ALT] = salt
        out[i, M_INC] = HALF_PI - el
        out[i, M_LOOK] = 1.0 if side >= 0.0 else -1.0
        out[i, M_ASC] = 1.0 if vz >= 0.0 else 0.0
        out[i, M_SUB_LAT] = slat
        out[i, M_SUB_LON] = slon
        out[i, M_SPEED] = math.sqrt(vx * vx + vy * vy + vz * vz)
        # ground-track heading at the sub-satellite point
        sl = math.sin(slat)
        cl = math.cos(slat)
        so = math.sin(slon)
        co = math.cos(slon)
        ve = -so * vx + co * vy
        vn = -sl * co * vx - sl * so * vy + cl * vz
        hd = math.atan2(ve, vn)
        if hd < 0.0:
            hd += 2.0 * math.pi
        out[i, M_HEADING] = hd
        # ground distance from nadir to centroid
        r = math.sqrt(sx * sx + sy * sy + sz * sz)
        pu = math.sqrt(pts[0, 0] ** 2 + pts[0, 1] ** 2 + pts[0, 2] ** 2)
        cc = (sx * pts[0, 0] + sy * pts[0, 1] + sz * pts[0, 2]) / (r * pu)
        if cc > 1.0:
            cc = 1.0
        out[i, M_GROUND_DIST] = math.acos(cc) * R_MEAN
        # sun at the centroid
        jd = tca / 86400.0 + UNIX_JD0
        ux, uy, uz = sun_ecef_unit(jd)
        saz, sel, _ = enu_az_el(plat, plon, ux * 1e5, uy * 1e5, uz * 1e5)
        out[i, M_SUN_EL] = sel
        out[i, M_SUN_AZ] = saz
        sub_sun_lon = math.atan2(uy, ux)
        lst = 12.0 + (plon - sub_sun_lon) * 12.0 / math.pi
        out[i, M_LST] = lst % 24.0
        # start / end geometry
        s0 = state_at(P, V, row, ts, t0, step)
        g0 = _geom(s0[0], s0[1], s0[2], s0[3], s0[4], s0[5], pts[0, 0], pts[0, 1], pts[0, 2], plat, plon)
        out[i, M_AZ_START] = g0[0]
        out[i, M_EL_START] = g0[1]
        out[i, M_ON_START] = g0[3]
        s1 = state_at(P, V, row, te, t0, step)
        g1 = _geom(s1[0], s1[1], s1[2], s1[3], s1[4], s1[5], pts[0, 0], pts[0, 1], pts[0, 2], plat, plon)
        out[i, M_AZ_END] = g1[0]
        out[i, M_EL_END] = g1[1]
        out[i, M_ON_END] = g1[3]
        # --- scan the interval for coverage and extremes
        nsub = int((te - ts) / 4.0)
        if nsub < 12:
            nsub = 12
        if nsub > 60:
            nsub = 60
        covered = np.zeros(Np, np.bool_)
        on_min = 10.0
        el_max = -10.0
        rng_min = 1e12
        inc_lo = 10.0
        inc_hi = -10.0
        for k in range(nsub + 1):
            t = ts + (te - ts) * k / nsub
            qx, qy, qz, wx, wy, wz = state_at(P, V, row, t, t0, step)
            qr = math.sqrt(qx * qx + qy * qy + qz * qz)
            for j in range(Np):
                dx = pts[j, 0] - qx
                dy = pts[j, 1] - qy
                dz = pts[j, 2] - qz
                rng = math.sqrt(dx * dx + dy * dy + dz * dz)
                sin_el = -(dx * ups[j, 0] + dy * ups[j, 1] + dz * ups[j, 2]) / rng
                if j == 0:
                    e0 = math.asin(min(1.0, max(-1.0, sin_el)))
                    if e0 > el_max:
                        el_max = e0
                    if rng < rng_min:
                        rng_min = rng
                if sin_el <= 0.0:
                    continue
                ok = point_access(qx, qy, qz, wx, wy, wz, pts[j, 0], pts[j, 1], pts[j, 2],
                                  ups[j, 0], ups[j, 1], ups[j, 2], kind[a], for_rad[a], swath_h[a],
                                  inc_min[a], inc_max[a], look[a], min_el[a], squint[a])
                if ok:
                    covered[j] = True
                    ce = -(qx * dx + qy * dy + qz * dz) / (qr * rng)
                    if ce > 1.0:
                        ce = 1.0
                    eta = math.acos(ce)
                    if eta < on_min:
                        on_min = eta
                    inc = HALF_PI - math.asin(min(1.0, sin_el))
                    if inc < inc_lo:
                        inc_lo = inc
                    if inc > inc_hi:
                        inc_hi = inc
        ncov = 0
        for j in range(Np):
            if covered[j]:
                ncov += 1
        out[i, M_COV_FOR] = ncov / Np
        out[i, M_ON_MIN] = on_min if on_min < 9.0 else on
        out[i, M_EL_MAX] = el_max
        out[i, M_RANGE_MIN] = rng_min
        out[i, M_INC_MIN] = inc_lo if inc_lo < 9.0 else np.nan
        out[i, M_INC_MAX] = inc_hi if inc_hi > -9.0 else np.nan
        # --- fixed-swath coverage: cross-track distance of each point at TCA geometry
        if kind[a] == KIND_CONE and swath_h[a] > 0.0:
            # orbit-plane normal in ECEF (instantaneous ground track great circle)
            nx = sy * vz - sz * vy
            ny = sz * vx - sx * vz
            nz = sx * vy - sy * vx
            nn = math.sqrt(nx * nx + ny * ny + nz * nz)
            nx /= nn
            ny /= nn
            nz /= nn
            half = swath_h[a] / R_MEAN
            inside = 0
            for j in range(Np):
                pn = math.sqrt(pts[j, 0] ** 2 + pts[j, 1] ** 2 + pts[j, 2] ** 2)
                xt = math.asin(max(-1.0, min(1.0, (pts[j, 0] * nx + pts[j, 1] * ny + pts[j, 2] * nz) / pn)))
                if abs(xt) <= half:
                    inside += 1
            out[i, M_COV_SWATH] = inside / Np
    return out


# ------------------------------------------------------------------ freshness
@njit(cache=True, inline="always")
def _clamp1(x):
    if x > 1.0:
        return 1.0
    if x < -1.0:
        return -1.0
    return x


@njit(cache=True, parallel=True)
def freshness_bits(P, V, t0, step, ta, tb, rows, kind, for_rad, swath_h, inc_min, inc_max, look,
                   min_el, squint, daylight, cap_for, sun_min, sun_tab, w0, bin_sec, nbins,
                   cu, cell_rad, b_lat0, b_deg, n_blat, n_blon, b_start, vp_unit, vp_rad,
                   nthreads, seg_dt):
    """Per-cell bitsets of time bins in which any asset could capture the cell.

    The ground track is processed in segments of ``seg_dt`` seconds (aligned with
    the bins). A cell is captured during a segment when it lies within the swept
    footprint: the capsule of radius ``far`` around the segment for cone sensors,
    or the near/far strip on the look side (zero-Doppler, +/- squint) for SAR.
    ``cu`` must be ordered by bucket (bucket k = cells b_start[k]:b_start[k+1]).
    Returns (nbytes, Nc) uint8.
    """
    Nc = cu.shape[0]
    nbytes = (nbins + 7) // 8
    bits = np.zeros((nthreads, nbytes, Nc), np.uint8)
    A = rows.shape[0]
    deg = math.pi / 180.0
    sun_thr = _clamp1(math.sin(sun_min) - cell_rad)
    sun_thr_ang = math.acos(sun_thr)
    global_vp = vp_rad >= math.pi
    for tid in prange(nthreads):
        for a in range(tid, A, nthreads):
            row = rows[a]
            if row < 0:
                continue
            is_sar = kind[a] == KIND_SAR
            lk = look[a]
            dl = daylight[a] == 1
            sin_sq = math.sin(squint[a])
            nseg = int(math.ceil((tb - ta) / seg_dt))
            i = 0
            ax, ay, az, avx, avy, avz = state_at(P, V, row, ta, t0, step)
            t_a = ta
            while i < nseg:
                t_b = ta + (i + 1) * seg_dt
                if t_b > tb:
                    t_b = tb
                bx, by, bz, bvx, bvy, bvz = state_at(P, V, row, t_b, t0, step)
                seg_t = t_a
                i += 1
                # current segment = (a-state at t_a) -> (b-state at t_b); shift for next
                sax = ax; say = ay; saz = az
                ax = bx; ay = by; az = bz
                t_a = t_b
                ra = math.sqrt(sax * sax + say * say + saz * saz)
                rb = math.sqrt(bx * bx + by * by + bz * bz)
                if ra < 1.0 or rb < 1.0:
                    continue
                uax = sax / ra; uay = say / ra; uaz = saz / ra
                ubx = bx / rb; uby = by / rb; ubz = bz / rb
                mx = uax + ubx; my = uay + uby; mz = uaz + ubz
                mn = math.sqrt(mx * mx + my * my + mz * mz)
                mx /= mn; my /= mn; mz /= mn
                L = math.acos(_clamp1(uax * ubx + uay * uby + uaz * ubz))
                rm = 0.5 * (ra + rb)
                far, near = far_near_reach(kind[a], for_rad[a], swath_h[a], inc_min[a], inc_max[a],
                                           min_el[a], rm, cap_for)
                sq_ang = 0.0
                if is_sar:
                    sq_ang = (rm - R_MEAN) * sin_sq / R_MEAN
                rho = far + cell_rad
                reach = rho + 0.5 * L + sq_ang
                if not global_vp:
                    dvp = math.acos(_clamp1(mx * vp_unit[0] + my * vp_unit[1] + mz * vp_unit[2]))
                    excess = dvp - (vp_rad + reach)
                    if excess > 0.0:
                        # cannot reach the viewport for a while: skip ahead
                        skip = int(excess / (L + 1e-9) * 0.8)
                        if skip > 1:
                            i += skip - 1
                            if i >= nseg:
                                break
                            t_a = ta + i * seg_dt
                            ax, ay, az, avx, avy, avz = state_at(P, V, row, t_a, t0, step)
                        continue
                b = int((seg_t + 0.5 * (t_b - seg_t) - w0) // bin_sec)
                if b < 0 or b >= nbins:
                    continue
                snx = 0.0; sny = 0.0; snz = 0.0
                if dl:
                    sk = (0.5 * (seg_t + t_b) - t0) / step
                    kk = int(sk)
                    if kk < 0:
                        kk = 0
                    if kk > sun_tab.shape[0] - 2:
                        kk = sun_tab.shape[0] - 2
                    fu = sk - kk
                    snx = sun_tab[kk, 0] * (1 - fu) + sun_tab[kk + 1, 0] * fu
                    sny = sun_tab[kk, 1] * (1 - fu) + sun_tab[kk + 1, 1] * fu
                    snz = sun_tab[kk, 2] * (1 - fu) + sun_tab[kk + 1, 2] * fu
                    if math.acos(_clamp1(mx * snx + my * sny + mz * snz)) > sun_thr_ang + reach:
                        continue
                # orbit-track normal (points left of motion)
                nx = uay * ubz - uaz * uby
                ny = uaz * ubx - uax * ubz
                nz = uax * uby - uay * ubx
                nn = math.sqrt(nx * nx + ny * ny + nz * nz)
                if nn < 1e-12:
                    continue
                nx /= nn; ny /= nn; nz /= nn
                cos_reach = math.cos(reach)
                cos_rho = math.cos(rho)
                byte = b >> 3
                mask = np.uint8(1 << (b & 7))
                lat = math.asin(_clamp1(mz))
                lon = math.atan2(my, mx)
                lat_lo = lat - reach
                lat_hi = lat + reach
                i0 = int(math.floor((lat_lo / deg - b_lat0) / b_deg))
                i1 = int(math.floor((lat_hi / deg - b_lat0) / b_deg))
                if i0 < 0:
                    i0 = 0
                if i1 > n_blat - 1:
                    i1 = n_blat - 1
                full_lon = lat_hi >= HALF_PI or lat_lo <= -HALF_PI
                dlon = 0.0
                if not full_lon:
                    cl = math.cos(lat)
                    sr = math.sin(reach)
                    if sr >= cl:
                        full_lon = True
                    else:
                        dlon = math.asin(sr / cl)
                if full_lon:
                    j0 = 0
                    j1 = n_blon - 1
                else:
                    j0 = int(math.floor(((lon - dlon) / deg + 180.0) / b_deg))
                    j1 = int(math.floor(((lon + dlon) / deg + 180.0) / b_deg))
                    if j1 - j0 >= n_blon:
                        j0 = 0
                        j1 = n_blon - 1
                bt = bits[tid, byte]
                near_lo = near - cell_rad
                far_hi = far + cell_rad
                along_lo = -sq_ang - cell_rad
                along_hi = L + sq_ang + cell_rad
                for bi in range(i0, i1 + 1):
                    for bj_raw in range(j0, j1 + 1):
                        bj = bj_raw % n_blon
                        bk = bi * n_blon + bj
                        for c in range(b_start[bk], b_start[bk + 1]):
                            if bt[c] & mask:
                                continue
                            cx = cu[c, 0]; cy = cu[c, 1]; cz = cu[c, 2]
                            if cx * mx + cy * my + cz * mz < cos_reach:
                                continue
                            dn = cx * nx + cy * ny + cz * nz  # sin(cross-track), +left
                            # along-track angle from A
                            px = cx - dn * nx; py = cy - dn * ny; pz = cz - dn * nz
                            qx = uay * pz - uaz * py
                            qy = uaz * px - uax * pz
                            qz = uax * py - uay * px
                            along = math.atan2(qx * nx + qy * ny + qz * nz,
                                               uax * px + uay * py + uaz * pz)
                            if is_sar:
                                xt = math.asin(_clamp1(dn))
                                side = -1 if xt > 0.0 else 1  # +1 = right of track
                                axt = abs(xt)
                                if axt < near_lo or axt > far_hi:
                                    continue
                                if along < along_lo or along > along_hi:
                                    continue
                                if lk != 0 and side != lk and axt > cell_rad:
                                    continue
                            else:
                                if along >= 0.0 and along <= L:
                                    if abs(dn) > math.sin(rho):
                                        continue
                                else:
                                    da = cx * uax + cy * uay + cz * uaz
                                    db = cx * ubx + cy * uby + cz * ubz
                                    if da < cos_rho and db < cos_rho:
                                        continue
                            if dl:
                                if cx * snx + cy * sny + cz * snz < sun_thr:
                                    continue
                            bt[c] |= mask
    out = np.zeros((nbytes, Nc), np.uint8)
    for k in prange(nbytes):
        for tid in range(nthreads):
            for c in range(Nc):
                out[k, c] |= bits[tid, k, c]
    return out
