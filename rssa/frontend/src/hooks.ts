import { useEffect, useRef, useState } from 'react';
import { api, passesFromColumns, type PositionsData } from './api';
import { filteredAssetKeys, searchRange, sensorPasses, useStore } from './store';
import { DAY, FRESH_HORIZON_H, HOUR } from './util';

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/** Status polling and satellite catalogue. */
export function useBootstrap() {
  const set = useStore((s) => s.set);
  const version = useStore((s) => s.status?.service.version);
  useEffect(() => {
    let alive = true;
    const load = () =>
      api.status().then((st) => alive && set({ status: st, loadError: null })).catch((e) => alive && set({ loadError: String(e.message ?? e) }));
    load();
    const id = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [set]);
  useEffect(() => {
    if (version == null) return;
    const ac = new AbortController();
    api
      .satellites(ac.signal)
      .then((r) => {
        const satMap = new Map(r.satellites.map((s) => [s.norad, s]));
        set({ satellites: r.satellites, satMap });
      })
      .catch((e) => {
        if (e.name !== 'AbortError') set({ loadError: String(e.message ?? e) });
      });
    return () => ac.abort();
  }, [version, set]);
}

/** Recompute passes whenever the AOI, search range or population changes. */
export function usePassesQuery() {
  const aoi = useStore((s) => s.aoi);
  const classes = useStore((s) => s.classes);
  const satMap = useStore((s) => s.satMap);
  const searchFrom = useStore((s) => s.searchFrom);
  const searchTo = useStore((s) => s.searchTo);
  const vs = useStore((s) => s.viewStart);
  const ve = useStore((s) => s.viewEnd);
  const range = searchRange({ searchFrom, searchTo, viewStart: vs, viewEnd: ve });
  const set = useStore((s) => s.set);
  // Snap to the minute so tiny timeline nudges do not refire the search.
  const key = useDebounced(
    JSON.stringify({ aoi, classes, a: Math.floor(range[0] / 60) * 60, b: Math.ceil(range[1] / 60) * 60 }),
    450,
  );
  useEffect(() => {
    const q = JSON.parse(key);
    if (!q.aoi || !satMap.size) {
      set({ passesRes: null, passes: [], passesLoading: false, passesError: null });
      return;
    }
    const ac = new AbortController();
    set({ passesLoading: true, passesError: null });
    const body: Record<string, unknown> = {
      aoi: q.aoi.type === 'circle'
        ? { type: 'circle', center: q.aoi.center, radius_km: q.aoi.radius_km }
        : { type: 'polygon', coordinates: q.aoi.coordinates },
      start: q.a,
      end: q.b,
      classes: q.classes,
    };
    api
      .passes(body, ac.signal)
      .then((res) => set({ passesRes: res, passes: passesFromColumns(res, satMap), passesLoading: false }))
      .catch((e) => {
        if (e.name === 'AbortError') return;
        set({ passesLoading: false, passesError: String(e.message ?? e) });
      });
    return () => ac.abort();
  }, [key, satMap, set]);
}

function freshResBbox(zoom: number, bounds: [number, number, number, number] | null): { res: number; bbox: number[] | null } {
  if (zoom < 2.2 || !bounds) return { res: 2, bbox: null };
  if (zoom < 3.6) return { res: 3, bbox: null };
  const res = zoom < 5 ? 4 : zoom < 6.4 ? 5 : 6;
  const g = 90 / 2 ** Math.floor(zoom);
  let [w, s, e, n] = bounds;
  const dw = (e - w) * 0.3;
  const dh = (n - s) * 0.3;
  w = Math.floor((w - dw) / g) * g;
  e = Math.ceil((e + dw) / g) * g;
  s = Math.max(-89.9, Math.floor((s - dh) / g) * g);
  n = Math.min(89.9, Math.ceil((n + dh) / g) * g);
  if (e - w >= 360) return { res: 3, bbox: null };
  const norm = (x: number) => ((((x + 180) % 360) + 360) % 360) - 180;
  return { res, bbox: [norm(w), s, norm(e) === -180 && e > w ? 180 : norm(e), n] };
}

/** Area freshness bitsets for the visible area and timeline window. */
export function useFreshnessQuery() {
  const fresh = useStore((s) => s.fresh);
  const viewStart = useStore((s) => s.viewStart);
  const viewEnd = useStore((s) => s.viewEnd);
  const classes = useStore((s) => s.classes);
  const filters = useStore((s) => s.filters);
  const selected = useStore((s) => s.selected);
  const satellites = useStore((s) => s.satellites);
  const satMap = useStore((s) => s.satMap);
  const zoom = useStore((s) => s.mapZoom);
  const bounds = useStore((s) => s.mapBounds);
  const setFresh = useStore((s) => s.setFresh);

  const { res, bbox } = freshResBbox(zoom, bounds);
  let assetKeys: string[];
  if (selected.length) {
    assetKeys = [];
    for (const n of selected) {
      const s = satMap.get(n);
      if (!s) continue;
      // All sensors of a selected satellite whose type is enabled (or all, if none is).
      const typed = s.sensors.filter((sn) => sensorPasses(s, sn, { ...filters, gsdMax: null, swathMin: null, specSource: 'any' }));
      for (const sn of typed.length ? typed : s.sensors) assetKeys.push(sn.asset);
    }
  } else {
    assetKeys = satellites.length ? filteredAssetKeys(satellites, classes, filters) : [];
  }
  const horizon = fresh.scale === 'custom' ? Math.max(FRESH_HORIZON_H, ...fresh.thresholds) : FRESH_HORIZON_H;
  const req = {
    view_start: Math.floor(viewStart / HOUR) * HOUR,
    view_end: Math.ceil(viewEnd / HOUR) * HOUR,
    mode: fresh.mode,
    lookback_h: horizon,
    lookahead_h: horizon,
    res,
    bbox,
    classes: selected.length ? ['imaging', 'unknown', 'communications', 'navigation', 'station', 'science'] : classes,
    asset_keys: assetKeys,
    cap_off_nadir: filters.offNadirMax < 90 ? filters.offNadirMax : null,
    min_el: filters.elevationMin > 0 ? filters.elevationMin : null,
    sun_min: filters.sunMin,
    require_daylight: filters.daylightOnly,
  };
  const key = useDebounced(JSON.stringify(req), 600);

  useEffect(() => {
    if (!fresh.enabled || !satellites.length) return;
    const body = JSON.parse(key);
    if (!body.asset_keys.length) {
      setFresh({ data: null, loading: false, error: null });
      return;
    }
    if (body.view_end - body.view_start > 40 * DAY) {
      setFresh({ loading: false, error: 'Timeline window too wide for freshness (max 40 days)' });
      return;
    }
    const ac = new AbortController();
    setFresh({ loading: true, error: null });
    api
      .freshness(body, ac.signal)
      .then((data) => setFresh({ data, loading: false }))
      .catch((e) => {
        if (e.name === 'AbortError') return;
        setFresh({ loading: false, error: String(e.message ?? e) });
      });
    return () => ac.abort();
  }, [key, fresh.enabled, satellites.length, setFresh]);
}

/** Ground tracks and swath edges for selected satellites. */
export function useTracks() {
  const selected = useStore((s) => s.selected);
  const viewStart = useStore((s) => s.viewStart);
  const viewEnd = useStore((s) => s.viewEnd);
  const playhead = useStore((s) => s.playhead);
  const set = useStore((s) => s.set);
  const a = Math.max(viewStart, playhead - 1.5 * DAY);
  const b = Math.min(viewEnd, playhead + 1.5 * DAY);
  const key = useDebounced(JSON.stringify({ selected, a: Math.floor(a / (6 * HOUR)) * 6 * HOUR, b: Math.ceil(b / (6 * HOUR)) * 6 * HOUR }), 300);
  useEffect(() => {
    const q = JSON.parse(key);
    if (!q.selected.length) {
      set({ tracks: [] });
      return;
    }
    const span = q.b - q.a;
    const step = span > 2 * DAY ? 60 : 30;
    const ac = new AbortController();
    api
      .tracks(q.selected, q.a, q.b, step, ac.signal)
      .then((r) => set({ tracks: r.tracks }))
      .catch(() => { /* keep previous */ });
    return () => ac.abort();
  }, [key, set]);
}

/** Satellite positions around the playhead (refetched as the playhead moves). */
export function usePositions(): PositionsData | null {
  const playhead = useStore((s) => s.playhead);
  const classes = useStore((s) => s.classes);
  const show = useStore((s) => s.showPositions);
  const [data, setData] = useState<{ d: PositionsData; cls: string } | null>(null);
  const pending = useRef<string | null>(null);
  const clsKey = classes.join(',');
  useEffect(() => {
    if (!show) return;
    if (data && data.cls === clsKey) {
      const d = data.d;
      if (d.t0 <= playhead - 120 && d.t0 + (d.nt - 1) * d.step >= playhead + 120) return;
    }
    const a = Math.floor((playhead - 30 * 60) / 60) * 60;
    const b = a + 90 * 60;
    const k = `${a}|${clsKey}`;
    if (pending.current === k) return;
    pending.current = k;
    api
      .positions(a, b, 60, classes)
      .then((d) => setData({ d, cls: clsKey }))
      .catch(() => { /* ignore */ })
      .finally(() => {
        if (pending.current === k) pending.current = null;
      });
  }, [playhead, clsKey, show]); // eslint-disable-line react-hooks/exhaustive-deps
  return show && data ? data.d : null;
}

/** Interpolated position of satellite i at time t: [lon, lat, altKm] or null. */
export function positionAt(d: PositionsData, i: number, t: number): [number, number, number] | null {
  const s = (t - d.t0) / d.step;
  if (s < 0 || s > d.nt - 1) return null;
  const k = Math.min(d.nt - 2, Math.floor(s));
  const u = s - k;
  const o = (i * d.nt + k) * 3;
  const lon0 = d.data[o];
  const lat0 = d.data[o + 1];
  const alt0 = d.data[o + 2];
  const lon1 = d.data[o + 3];
  const lat1 = d.data[o + 4];
  const alt1 = d.data[o + 5];
  if (!Number.isFinite(lon0) || !Number.isFinite(lon1)) return null;
  let dl = lon1 - lon0;
  if (dl > 180) dl -= 360;
  if (dl < -180) dl += 360;
  let lon = lon0 + dl * u;
  if (lon > 180) lon -= 360;
  if (lon < -180) lon += 360;
  return [lon, lat0 + (lat1 - lat0) * u, alt0 + (alt1 - alt0) * u];
}

/** Advance the playhead while playing; keep it inside the timeline window. */
export function usePlayback() {
  const playing = useStore((s) => s.playing);
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      const s = useStore.getState();
      let t = s.playhead + dt * s.speed;
      let { viewStart, viewEnd } = s;
      const span = viewEnd - viewStart;
      if (t > viewEnd - span * 0.1) {
        viewStart = t - span * 0.5;
        viewEnd = t + span * 0.5;
      }
      if (t < viewStart) t = viewStart;
      s.set({ playhead: t, viewStart, viewEnd });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
}
