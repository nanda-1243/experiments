import { create } from 'zustand';
import type { FreshnessData, Pass, PassesResponse, Satellite, Sensor, SensorType, Status, Track } from './api';
import { DAY, DEFAULT_THRESHOLDS, HOUR, SENSOR_TYPES, THRESHOLD_PRESETS } from './util';
import { autoThresholds } from './freshness';
import type { TileReq } from './lod';
import type { SpaceCat } from './space';

export type ViewMode = '2d' | '3d' | 'globe';
export type DrawMode = null | 'polygon' | 'rectangle' | 'pin';
export type Basemap = 'dark' | 'light' | 'satellite' | 'streets';

export interface AOI {
  type: 'polygon' | 'circle';
  coordinates?: [number, number][];
  center?: [number, number];
  radius_km?: number;
  label?: string;
}

export interface Filters {
  types: SensorType[];
  search: string;
  gsdMax: number | null;
  gsdEffMax: number | null;
  swathMin: number | null;
  offNadirMax: number;
  elevationMin: number;
  daylightOnly: boolean;
  sunMin: number;
  incMin: number;
  incMax: number;
  direction: 'any' | 'asc' | 'desc';
  look: 'any' | 'left' | 'right';
  coverageMin: number;
  durationMin: number;
  lstFrom: number;
  lstTo: number;
  countries: string[];
  operators: string[];
  constellations: string[];
  regimes: string[];
  specSource: 'any' | 'catalog' | 'estimated';
  confidence: string[];
  tleAgeMax: number | null;
  altMin: number | null;
  altMax: number | null;
}

export const DEFAULT_FILTERS: Filters = {
  types: SENSOR_TYPES.filter((t) => t.defaultOn).map((t) => t.id),
  search: '',
  gsdMax: null,
  gsdEffMax: null,
  swathMin: null,
  offNadirMax: 90,
  elevationMin: 0,
  daylightOnly: true,
  sunMin: 10,
  incMin: 0,
  incMax: 90,
  direction: 'any',
  look: 'any',
  coverageMin: 0,
  durationMin: 0,
  lstFrom: 0,
  lstTo: 24,
  countries: [],
  operators: [],
  constellations: [],
  regimes: [],
  specSource: 'any',
  confidence: [],
  tleAgeMax: null,
  altMin: null,
  altMax: null,
};

export interface FreshState {
  enabled: boolean;
  mode: 'last' | 'next';
  scale: 'auto' | 'minutes' | 'hours' | 'custom';
  detail: 'coarse' | 'normal' | 'fine';
  thresholds: number[];
  opacity: number;
  data: FreshnessData | null;
  loading: boolean;
  error: string | null;
}

export type HelpTab = 'stories' | 'manual' | 'glossary' | 'keys';

/** localStorage that never throws (private mode, blocked storage). */
export const prefs = {
  get(k: string): string | null {
    try {
      return window.localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string | null) {
    try {
      if (v == null) window.localStorage.removeItem(k);
      else window.localStorage.setItem(k, v);
    } catch { /* ignore */ }
  },
};

export interface SpaceState {
  /** whole-catalogue layer on/off */
  enabled: boolean;
  cats: Record<SpaceCat, boolean>;
  /** category panel open */
  panel: boolean;
}

interface State {
  /** null until /api/auth/me has answered */
  auth: { enabled: boolean; user: string | null } | null;
  status: Status | null;
  satellites: Satellite[];
  satMap: Map<number, Satellite>;
  loadError: string | null;

  view: ViewMode;
  basemap: Basemap;
  altScale: number;
  space: SpaceState;
  /** day/night shading on the map */
  showNight: boolean;
  /** help center drawer */
  help: { open: boolean; tab: HelpTab; anchor: string | null };
  /** first-run welcome card */
  welcome: boolean;
  /** "what to do next" hint bar */
  hints: boolean;
  /** bump to focus the search box */
  omniFocus: number;
  /** display-settings popover (left rail) */
  displayOpen: boolean;
  showLabels: boolean;
  mapZoom: number;
  mapBounds: [number, number, number, number] | null;
  flyTo: { lon: number; lat: number; zoom?: number; key: number } | null;
  fitAoi: number;

  aoi: AOI | null;
  drawMode: DrawMode;
  pinRadiusKm: number;

  viewStart: number;
  viewEnd: number;
  playhead: number;
  playing: boolean;
  speed: number;
  searchFrom: number | null;
  searchTo: number | null;

  classes: string[];
  filters: Filters;

  passesRes: PassesResponse | null;
  passes: Pass[];
  passesLoading: boolean;
  passesError: string | null;

  selected: number[];
  detailNorad: number | null;
  hoverPass: number | null;
  activePass: number | null;
  tracks: Track[];

  fresh: FreshState;
  /** level-of-detail tiles wanted for the current camera (nearest first) */
  freshTiles: TileReq[];
  cellQuery: { h3: string; x: number; y: number } | null;

  tab: 'sats' | 'passes';
  leftOpen: boolean;
  rightOpen: boolean;

  set: (p: Partial<State>) => void;
  setFilters: (p: Partial<Filters>) => void;
  setFresh: (p: Partial<FreshState>) => void;
  setSpace: (p: Partial<SpaceState>) => void;
  toggleSelected: (norad: number, only?: boolean) => void;
  setTimeWindow: (start: number, end: number) => void;
}

const now = Math.floor(Date.now() / 1000);

export const useStore = create<State>((set) => ({
  auth: null,
  status: null,
  satellites: [],
  satMap: new Map(),
  loadError: null,

  view: 'globe',
  basemap: 'dark',
  altScale: 0.1,
  showNight: true,
  help: { open: false, tab: 'stories', anchor: null },
  welcome: typeof window !== 'undefined' && prefs.get('rssa:welcome') !== 'seen',
  hints: typeof window !== 'undefined' && prefs.get('rssa:hints') !== 'off',
  omniFocus: 0,
  displayOpen: false,
  space: { enabled: true, panel: false, cats: { eo: true, military: true, comms: true, nav: true, station: true, other: true } },
  showLabels: true,
  mapZoom: 1.6,
  mapBounds: null,
  flyTo: null,
  fitAoi: 0,

  aoi: null,
  drawMode: null,
  pinRadiusKm: 25,

  viewStart: now - 12 * HOUR,
  viewEnd: now + 12 * HOUR,
  playhead: now,
  playing: false,
  speed: 60,
  searchFrom: null,
  searchTo: null,

  classes: ['imaging'],
  filters: DEFAULT_FILTERS,

  passesRes: null,
  passes: [],
  passesLoading: false,
  passesError: null,

  selected: [],
  detailNorad: null,
  hoverPass: null,
  activePass: null,
  tracks: [],

  fresh: { enabled: false, mode: 'last', scale: 'auto', detail: 'normal', thresholds: DEFAULT_THRESHOLDS, opacity: 0.55, data: null, loading: false, error: null },
  freshTiles: [],
  cellQuery: null,

  tab: 'sats',
  leftOpen: false,
  rightOpen: false,

  set: (p) => set(p),
  setFilters: (p) => set((s) => ({ filters: { ...s.filters, ...p } })),
  setFresh: (p) => set((s) => ({ fresh: { ...s.fresh, ...p } })),
  setSpace: (p) => set((s) => ({ space: { ...s.space, ...p } })),
  toggleSelected: (norad, only) =>
    set((s) => {
      if (only) return { selected: s.selected.length === 1 && s.selected[0] === norad ? [] : [norad] };
      return { selected: s.selected.includes(norad) ? s.selected.filter((n) => n !== norad) : [...s.selected, norad] };
    }),
  setTimeWindow: (start, end) =>
    set((s) => {
      const minSpan = 10 * 60;
      const maxSpan = 45 * DAY;
      let a = start;
      let b = end;
      if (b - a < minSpan) {
        const c = (a + b) / 2;
        a = c - minSpan / 2;
        b = c + minSpan / 2;
      }
      if (b - a > maxSpan) {
        const c = (a + b) / 2;
        a = c - maxSpan / 2;
        b = c + maxSpan / 2;
      }
      return { viewStart: a, viewEnd: b, playhead: Math.min(Math.max(s.playhead, a), b) };
    }),
}));

/** Effective search range: explicit From/To if set, else the timeline window. */
export function searchRange(s: { searchFrom: number | null; searchTo: number | null; viewStart: number; viewEnd: number }): [number, number] {
  const a = s.searchFrom ?? s.viewStart;
  const b = s.searchTo ?? s.viewEnd;
  return a < b ? [a, b] : [s.viewStart, s.viewEnd];
}

// ------------------------------------------------------------------ filters
export function sensorPasses(sat: Satellite, sensor: Sensor, f: Filters): boolean {
  if (!f.types.includes(sensor.type)) return false;
  if (f.gsdMax != null && (sensor.gsd == null || sensor.gsd > f.gsdMax)) return false;
  if (f.swathMin != null && (sensor.swath == null || sensor.swath < f.swathMin)) return false;
  if (f.specSource === 'catalog' && (sat.spec_source !== 'catalog' || sensor.estimated)) return false;
  if (f.specSource === 'estimated' && !(sat.spec_source === 'estimated' || sensor.estimated)) return false;
  return true;
}

export function satPasses(sat: Satellite, f: Filters): boolean {
  if (f.search) {
    const q = f.search.trim().toLowerCase();
    if (q) {
      const hay = `${sat.name} ${sat.norad} ${sat.cospar ?? ''} ${sat.constellation ?? ''} ${sat.operator ?? ''} ${sat.country ?? ''} ${sat.owner_name ?? ''}`.toLowerCase();
      if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
    }
  }
  if (f.countries.length && !f.countries.includes(countryOf(sat))) return false;
  if (f.operators.length && !f.operators.includes(sat.operator ?? '—')) return false;
  if (f.constellations.length && !f.constellations.includes(sat.constellation ?? '—')) return false;
  if (f.regimes.length && !f.regimes.includes(sat.regime)) return false;
  if (f.confidence.length && !f.confidence.includes(sat.confidence)) return false;
  const alt = sat.perigee_km != null && sat.apogee_km != null ? (sat.perigee_km + sat.apogee_km) / 2 : null;
  if (f.altMin != null && (alt == null || alt < f.altMin)) return false;
  if (f.altMax != null && (alt == null || alt > f.altMax)) return false;
  return true;
}

export function countryOf(sat: Satellite): string {
  return sat.country ?? sat.owner_name ?? sat.owner ?? '—';
}

export function passPasses(p: Pass, f: Filters): boolean {
  if (!satPasses(p.sat, f) || !sensorPasses(p.sat, p.sensor, f)) return false;
  const sar = p.sensor.type === 'sar';
  if (!sar && p.off_nadir_min > f.offNadirMax) return false;
  if (p.elevation_max < f.elevationMin) return false;
  if (f.daylightOnly && p.sensor.daylight && p.sun_el < f.sunMin) return false;
  if (sar && (f.incMin > 0 || f.incMax < 90)) {
    const lo = p.incidence_min ?? p.incidence;
    const hi = p.incidence_max ?? p.incidence;
    if (hi < f.incMin || lo > f.incMax) return false;
  }
  if (f.direction !== 'any' && p.direction !== f.direction) return false;
  if (f.look !== 'any' && p.look !== f.look) return false;
  if (p.coverage < f.coverageMin) return false;
  if (p.duration < f.durationMin) return false;
  if (f.gsdEffMax != null && (p.gsd_eff == null || p.gsd_eff > f.gsdEffMax)) return false;
  if (f.tleAgeMax != null && Math.abs(p.tle_age_days) > f.tleAgeMax) return false;
  if (f.lstFrom !== 0 || f.lstTo !== 24) {
    const h = p.local_solar_time;
    const ok = f.lstFrom <= f.lstTo ? h >= f.lstFrom && h <= f.lstTo : h >= f.lstFrom || h <= f.lstTo;
    if (!ok) return false;
  }
  return true;
}

/** Asset keys of every sensor that passes satellite-level filters (for freshness). */
export function filteredAssetKeys(sats: Satellite[], classes: string[], f: Filters): string[] {
  const out: string[] = [];
  for (const s of sats) {
    if (!classes.includes(s.class)) continue;
    if (!satPasses(s, f)) continue;
    for (const sn of s.sensors) if (sensorPasses(s, sn, f)) out.push(sn.asset);
  }
  return out;
}

/** Bucket thresholds currently in effect (resolves the auto / preset scales). */
export function effectiveThresholds(fresh: FreshState, playhead: number): number[] {
  if (fresh.scale === 'custom') return fresh.thresholds;
  if (fresh.scale === 'minutes' || fresh.scale === 'hours') return THRESHOLD_PRESETS[fresh.scale];
  if (!fresh.data) return THRESHOLD_PRESETS.hours;
  return autoThresholds(fresh.data, playhead, fresh.mode, THRESHOLD_PRESETS);
}

// Dev-only handle for debugging in the browser console.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as { __rssa: typeof useStore }).__rssa = useStore;
}
