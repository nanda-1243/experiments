import { useEffect, useRef, useState } from 'react';
import { cellToChildren, cellToParent, getResolution } from 'h3-js';
import { api, passesFromColumns, type FreshnessData, type FreshTile, type PositionsData } from './api';
import type { TileReq } from './lod';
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

// ------------------------------------------------------------ freshness LOD
// Client-side tile cache: key = `${filterKey}|${tile}:${k}`, insertion-ordered for LRU.
const tileCache = new Map<string, FreshTile & { nbytes: number; w0: number; binSec: number; meta: { assets: number; satellites: number } }>();
const inflight = new Set<string>();
const TILE_CACHE_MAX = 900;

function cacheGet(key: string) {
  const e = tileCache.get(key);
  if (e) {
    tileCache.delete(key);
    tileCache.set(key, e);
  }
  return e;
}

function cachePut(key: string, e: Parameters<typeof tileCache.set>[1]) {
  tileCache.set(key, e);
  while (tileCache.size > TILE_CACHE_MAX) tileCache.delete(tileCache.keys().next().value!);
}

/** Request body (without tiles) shared by every tile of the current view. */
function useFreshFilterKey(): string {
  const fresh = useStore((s) => s.fresh);
  const viewStart = useStore((s) => s.viewStart);
  const viewEnd = useStore((s) => s.viewEnd);
  const classes = useStore((s) => s.classes);
  const filters = useStore((s) => s.filters);
  const selected = useStore((s) => s.selected);
  const satellites = useStore((s) => s.satellites);
  const satMap = useStore((s) => s.satMap);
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
  // The server returns whole UTC days, so snap the window to days: panning within a
  // day keeps every cached tile valid.
  const body = {
    view_start: Math.floor(viewStart / DAY) * DAY,
    view_end: Math.ceil(viewEnd / DAY) * DAY,
    mode: fresh.mode,
    lookback_h: horizon,
    lookahead_h: horizon,
    classes: selected.length ? ['imaging', 'unknown', 'communications', 'navigation', 'station', 'science'] : classes,
    asset_keys: assetKeys,
    cap_off_nadir: filters.offNadirMax < 90 ? filters.offNadirMax : null,
    min_el: filters.elevationMin > 0 ? filters.elevationMin : null,
    sun_min: filters.sunMin,
    require_daylight: filters.daylightOnly,
  };
  return useDebounced(JSON.stringify(body), 400);
}

/**
 * Level-of-detail freshness: fetches the tiles the map asks for (nearest first, in
 * batches), caches them, and composes what is on screen. Tiles not loaded yet are
 * stood in for by a cached coarser ancestor, the same tile at another depth, or
 * cached finer children, so zooming and panning never blank the map.
 */
export function useFreshnessLod() {
  const enabled = useStore((s) => s.fresh.enabled);
  const desired = useStore((s) => s.freshTiles);
  const setFresh = useStore((s) => s.setFresh);
  const hasSats = useStore((s) => s.satellites.length > 0);
  const fk = useFreshFilterKey();
  const [version, setVersion] = useState(0);
  const ctrl = useRef<{ fk: string; ac: AbortController } | null>(null);
  const meta = useRef<{ assets: number; satellites: number; computeMs: number }>({ assets: 0, satellites: 0, computeMs: 0 });

  // ---- fetch missing tiles
  useEffect(() => {
    if (!enabled || !hasSats || !desired.length) return;
    const body = JSON.parse(fk);
    if (!body.asset_keys.length) {
      setFresh({ data: null, loading: false, error: null });
      return;
    }
    if (body.view_end - body.view_start > 40 * DAY) {
      setFresh({ loading: false, error: 'Timeline window too wide for freshness (max 40 days)' });
      return;
    }
    if (!ctrl.current || ctrl.current.fk !== fk) {
      ctrl.current?.ac.abort();
      ctrl.current = { fk, ac: new AbortController() };
    }
    const { ac } = ctrl.current;
    const missing = desired.filter((t) => !tileCache.has(`${fk}|${t.key}`) && !inflight.has(`${fk}|${t.key}`));
    if (!missing.length) return;
    // Batches of <= 24 tiles and <= 9000 cells, nearest first; two requests at a time.
    const batches: typeof missing[] = [];
    let cur: typeof missing = [];
    let cells = 0;
    for (const t of missing) {
      const n = 7 ** t.k;
      if (cur.length && (cur.length >= 24 || cells + n > 9000)) {
        batches.push(cur);
        cur = [];
        cells = 0;
      }
      cur.push(t);
      cells += n;
    }
    if (cur.length) batches.push(cur);
    for (const t of missing) inflight.add(`${fk}|${t.key}`);
    setFresh({ loading: true, error: null });
    let next = 0;
    const worker = async () => {
      while (next < batches.length && !ac.signal.aborted) {
        const batch = batches[next++];
        try {
          const r = await api.freshnessTiles({ ...body, tiles: batch.map((t) => t.key) }, ac.signal);
          meta.current = { assets: r.assets, satellites: r.satellites, computeMs: r.computeMs };
          for (const t of r.tiles) {
            cachePut(`${fk}|${t.tile}:${t.k}`, { ...t, nbytes: r.nbytes, w0: r.w0, binSec: r.binSec, meta: { assets: r.assets, satellites: r.satellites } });
          }
          setVersion((v) => v + 1);
        } catch (e) {
          if ((e as Error).name !== 'AbortError') setFresh({ error: String((e as Error).message ?? e) });
        } finally {
          for (const t of batch) inflight.delete(`${fk}|${t.key}`);
        }
      }
    };
    Promise.all([worker(), worker()]).then(() => setVersion((v) => v + 1));
  }, [fk, desired, enabled, hasSats, setFresh]);

  // ---- compose the visible data set
  useEffect(() => {
    if (!enabled) return;
    const pending = desired.filter((t) => !tileCache.has(`${fk}|${t.key}`)).length;
    const loading = desired.some((t) => inflight.has(`${fk}|${t.key}`));
    const composed = composeTiles(fk, desired);
    const prev = useStore.getState().fresh.data;
    // Keep the previous picture while a new filter set has barely started loading.
    if (!composed || (prev && composed.lod!.loaded < desired.length * 0.4 && composed.lod!.fallback === 0 && pending > 0)) {
      setFresh({ loading: loading || pending > 0 });
      return;
    }
    composed.assets = meta.current.assets;
    composed.satellites = meta.current.satellites;
    composed.computeMs = meta.current.computeMs;
    composed.mode = JSON.parse(fk).mode;
    setFresh({ data: composed, loading });
  }, [version, desired, fk, enabled, setFresh]);
}

function composeTiles(fk: string, desired: TileReq[]): FreshnessData | null {
  const cells: string[] = [];
  const res: number[] = [];
  const chunks: [Uint8Array, number][] = [];
  const seen = new Set<string>();
  let nbytes = 0;
  let w0 = 0;
  let binSec = 600;
  let loaded = 0;
  let fallback = 0;
  const addCell = (e: FreshTile & { nbytes: number }, i: number) => {
    const id = e.cells[i];
    if (seen.has(id)) return;
    seen.add(id);
    cells.push(id);
    res.push(e.res);
    chunks.push([e.bits, i * e.nbytes]);
  };
  const take = (e: FreshTile & { nbytes: number; w0: number; binSec: number }) => {
    nbytes = e.nbytes;
    w0 = e.w0;
    binSec = e.binSec;
  };
  const any = (tile: string) => {
    for (const k of [3, 2, 1]) {
      const e = cacheGet(`${fk}|${tile}:${k}`);
      if (e) return e;
    }
    return undefined;
  };
  for (const t of desired) {
    const exact = cacheGet(`${fk}|${t.key}`);
    if (exact) {
      take(exact);
      loaded++;
      for (let i = 0; i < exact.cells.length; i++) addCell(exact, i);
      continue;
    }
    const tres = getResolution(t.tile);
    // 1) the same tile at another depth
    const same = any(t.tile);
    if (same) {
      take(same);
      fallback++;
      for (let i = 0; i < same.cells.length; i++) addCell(same, i);
      continue;
    }
    // 2) a coarser ancestor tile
    let done = false;
    for (let r = tres - 1; r >= 0 && !done; r--) {
      const anc = any(cellToParent(t.tile, r));
      if (!anc) continue;
      take(anc);
      fallback++;
      done = true;
      if (anc.res > tres) {
        for (let i = 0; i < anc.cells.length; i++) if (cellToParent(anc.cells[i], tres) === t.tile) addCell(anc, i);
      } else {
        if (!anc.index) anc.index = new Map(anc.cells.map((c, i) => [c, i]));
        const i = anc.index.get(cellToParent(t.tile, anc.res));
        if (i != null) addCell(anc, i);
      }
    }
    if (done) continue;
    // 3) finer children tiles
    for (const ch of cellToChildren(t.tile, tres + 1)) {
      const e = any(ch);
      if (!e) continue;
      take(e);
      fallback++;
      for (let i = 0; i < e.cells.length; i++) addCell(e, i);
    }
  }
  if (!cells.length) return null;
  const bits = new Uint8Array(cells.length * nbytes);
  for (let i = 0; i < chunks.length; i++) {
    const [src, off] = chunks[i];
    bits.set(src.subarray(off, off + nbytes), i * nbytes);
  }
  const cellRes = Uint8Array.from(res);
  let minRes = 99;
  let maxRes = 0;
  for (const r of cellRes) {
    if (r < minRes) minRes = r;
    if (r > maxRes) maxRes = r;
  }
  return {
    w0, w1: w0 + (nbytes / 18) * DAY, binSec, nbins: nbytes * 8, nbytes, ncells: cells.length,
    res: maxRes, assets: 0, satellites: 0, mode: 'last', computeMs: 0, cells, bits, cellRes,
    lod: { tiles: desired.length, loaded, fallback, minRes, maxRes },
  };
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
/**
 * Server-side positions of the selected satellites around the playhead (same
 * ephemeris and historical element sets as the pass search, so markers sit
 * exactly on their tracks). The rest of the catalogue comes from the
 * client-side SGP4 worker (space.ts).
 */
export function usePositions(): PositionsData | null {
  const playhead = useStore((s) => s.playhead);
  const selected = useStore((s) => s.selected);
  const [data, setData] = useState<{ d: PositionsData; key: string } | null>(null);
  const pending = useRef<string | null>(null);
  const selKey = [...selected].sort((a, b) => a - b).join(',');
  useEffect(() => {
    if (!selKey) return;
    if (data && data.key === selKey) {
      const d = data.d;
      if (d.t0 <= playhead - 120 && d.t0 + (d.nt - 1) * d.step >= playhead + 120) return;
    }
    const a = Math.floor((playhead - 30 * 60) / 60) * 60;
    const b = a + 90 * 60;
    const k = `${a}|${selKey}`;
    if (pending.current === k) return;
    pending.current = k;
    api
      .positions(a, b, 30, [], undefined, selKey.split(',').map(Number))
      .then((d) => setData({ d, key: selKey }))
      .catch(() => { /* ignore */ })
      .finally(() => {
        if (pending.current === k) pending.current = null;
      });
  }, [playhead, selKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return selKey && data && data.key === selKey ? data.d : null;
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
