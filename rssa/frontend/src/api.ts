// API client, response types and binary decoders.

export type SensorType =
  | 'optical' | 'multispectral' | 'hyperspectral' | 'sar' | 'thermal' | 'video' | 'weather'
  | 'atmospheric' | 'microwave' | 'altimeter' | 'lidar' | 'rf' | 'recon' | 'unknown';

export interface Sensor {
  id: string;
  type: SensorType;
  gsd: number | null;
  gsd_ms: number | null;
  swath: number | null;
  for: number | null;
  inc: [number, number] | null;
  look: 'left' | 'right' | 'both' | null;
  band: string | null;
  min_el: number;
  daylight: boolean;
  estimated: boolean;
  bands: string | null;
  asset: string;
}

export interface Satellite {
  norad: number;
  name: string;
  cospar: string | null;
  class: string;
  regime: string;
  constellation: string | null;
  operator: string | null;
  country: string | null;
  confidence: string;
  notes: string | null;
  spec_source: 'catalog' | 'estimated';
  owner: string | null;
  owner_name: string | null;
  object_type: string | null;
  ops_status: string | null;
  launch_date: string | null;
  launch_site: string | null;
  epoch: string;
  mean_motion: number;
  period_min: number | null;
  eccentricity: number;
  inclination: number;
  raan: number;
  arg_perigee: number;
  mean_anomaly: number;
  bstar: number;
  semi_major_km: number | null;
  apogee_km: number | null;
  perigee_km: number | null;
  rcs: number | null;
  rev_at_epoch: number | null;
  sensors: Sensor[];
}

export interface SatelliteDetail extends Satellite {
  tle: [string, string] | null;
  element_history: {
    epoch: string; mean_motion: number; eccentricity: number; inclination: number; raan: number;
    arg_perigee: number; mean_anomaly: number; bstar: number; source: string; fetched: string | null;
  }[];
}

export interface Status {
  server_time: number;
  store: { gp_rows: number; gp_satellites: number; oldest_epoch: string | null; newest_epoch: string | null; active: number; satcat: number };
  service: { version: number; satellites: number; assets: number; classes: Record<string, number> };
  fetches: { source: string; started: string | null; finished: string | null; rows: number; new: number; status: string; message: string }[];
  refresh_hours: number;
  auto_refresh: boolean;
  spacetrack: { enabled: boolean; running: boolean; last: unknown };
}

export interface PassColumns {
  asset: string[]; norad: number[]; start: number[]; end: number[]; tca: number[]; duration: number[];
  clipped: number[]; off_nadir: number[]; off_nadir_min: number[]; off_nadir_start: number[];
  off_nadir_end: number[]; elevation: number[]; elevation_max: number[]; azimuth: number[];
  az_start: number[]; el_start: number[]; az_end: number[]; el_end: number[]; range_km: number[];
  range_min_km: number[]; ground_dist_km: number[]; altitude_km: number[]; incidence: number[];
  incidence_min: (number | null)[]; incidence_max: (number | null)[]; look: string[];
  direction: string[]; heading: number[]; sun_el: number[]; sun_az: number[];
  local_solar_time: number[]; coverage: number[]; swath_coverage: (number | null)[];
  sub_lat: number[]; sub_lon: number[]; speed_kms: number[]; gsd_eff: (number | null)[];
  tle_epoch: number[]; tle_age_days: number[];
}

export interface PassesResponse {
  count: number;
  passes: PassColumns;
  aoi: { type: string; centroid: [number, number]; polygon: [number, number][]; area_km2: number; samples: number };
  range: [number, number];
  assets_considered: number;
  satellites_considered: number;
  compute_ms: number;
  note?: string;
}

export interface Pass {
  id: number;
  asset: string;
  norad: number;
  sensorIndex: number;
  sat: Satellite;
  sensor: Sensor;
  start: number; end: number; tca: number; duration: number; clipped: number;
  off_nadir: number; off_nadir_min: number; off_nadir_start: number; off_nadir_end: number;
  elevation: number; elevation_max: number; azimuth: number; az_start: number; el_start: number;
  az_end: number; el_end: number; range_km: number; range_min_km: number; ground_dist_km: number;
  altitude_km: number; incidence: number; incidence_min: number | null; incidence_max: number | null;
  look: string; direction: string; heading: number; sun_el: number; sun_az: number;
  local_solar_time: number; coverage: number; swath_coverage: number | null; sub_lat: number;
  sub_lon: number; speed_kms: number; gsd_eff: number | null; tle_epoch: number; tle_age_days: number;
}

export interface TrackEdge { lon: number[]; lat: number[] }
export interface Track {
  norad: number;
  t: number[];
  lon: number[];
  lat: number[];
  alt: number[];
  sun_el: number[];
  sensors: { asset: string; type: string; edges: Record<string, TrackEdge> }[];
}

export interface CellDetail {
  h3: string;
  center: [number, number];
  boundary: [number, number][];
  t: number;
  last: CellOpportunity[];
  next: CellOpportunity[];
  total_in_window: number;
  area_km2: number;
}
export interface CellOpportunity {
  asset: string; norad: number; name: string; sensor: string; type: string; start: number;
  end: number; tca: number; off_nadir: number; gsd_eff: number | null; sun_el: number;
}

export interface FreshnessData {
  w0: number; w1: number; binSec: number; nbins: number; nbytes: number; ncells: number;
  res: number; assets: number; satellites: number; mode: string; computeMs: number;
  cells: string[];
  bits: Uint8Array; // ncells * nbytes
  /** per-cell H3 resolution when resolutions are mixed (level of detail) */
  cellRes?: Uint8Array;
  lod?: { tiles: number; loaded: number; fallback: number; minRes: number; maxRes: number };
}

export interface FreshTile {
  tile: string;
  k: number;
  res: number;
  cells: string[];
  bits: Uint8Array; // cells.length * nbytes
  index?: Map<string, number>;
}

export interface FreshTilesResponse {
  w0: number; w1: number; binSec: number; nbins: number; nbytes: number;
  assets: number; satellites: number; computeMs: number; computedCells: number;
  tiles: FreshTile[];
}

export interface PositionsData {
  t0: number; step: number; nt: number; ns: number;
  norads: Uint32Array;
  data: Float32Array; // ns * nt * 3 (lon, lat, alt km)
}

// Called when any API request comes back 401 (session missing or expired).
let onUnauthorized: () => void = () => {};
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

export interface AuthState {
  auth_enabled: boolean;
  user: string | null;
  expires?: number;
}

export const authApi = {
  me: async (): Promise<AuthState> => {
    const r = await fetch('/api/auth/me', { credentials: 'same-origin' });
    if (r.status === 401) return { auth_enabled: true, user: null };
    if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
    return r.json();
  },
  login: async (username: string, password: string): Promise<{ ok: true; state: AuthState } | { ok: false; status: number; message: string }> => {
    const r = await fetch('/api/auth/login', {
      method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    if (r.ok) return { ok: true, state: await r.json() };
    let message = r.statusText;
    try { message = (await r.json()).detail ?? message; } catch { /* ignore */ }
    return { ok: false, status: r.status, message };
  },
  logout: () => fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }),
};

async function json<T>(r: Response): Promise<T> {
  if (r.status === 401) onUnauthorized();
  if (!r.ok) {
    let msg = `${r.status} ${r.statusText}`;
    try {
      const j = await r.json();
      if (j?.detail) msg = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail);
    } catch { /* ignore */ }
    throw new Error(msg);
  }
  return r.json() as Promise<T>;
}

export const api = {
  status: (signal?: AbortSignal) => fetch('/api/status', { signal }).then((r) => json<Status>(r)),
  satellites: (signal?: AbortSignal) =>
    fetch('/api/satellites', { signal }).then((r) => json<{ version: number; satellites: Satellite[] }>(r)),
  satellite: (norad: number, signal?: AbortSignal) =>
    fetch(`/api/satellite/${norad}`, { signal }).then((r) => json<SatelliteDetail>(r)),
  passes: (body: unknown, signal?: AbortSignal) =>
    fetch('/api/passes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal })
      .then((r) => json<PassesResponse>(r)),
  freshness: async (body: unknown, signal?: AbortSignal): Promise<FreshnessData> => {
    const r = await fetch('/api/freshness', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
    if (!r.ok) await json(r);
    return decodeFreshness(await r.arrayBuffer());
  },
  freshnessTiles: async (body: unknown, signal?: AbortSignal): Promise<FreshTilesResponse> => {
    const r = await fetch('/api/freshness/tiles', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
    if (!r.ok) await json(r);
    return decodeFreshTiles(await r.arrayBuffer());
  },
  cell: (body: unknown, signal?: AbortSignal) =>
    fetch('/api/freshness/cell', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal })
      .then((r) => json<CellDetail>(r)),
  tracks: (norads: number[], start: number, end: number, step: number, signal?: AbortSignal) =>
    fetch(`/api/tracks?norads=${norads.join(',')}&start=${start}&end=${end}&step=${step}`, { signal })
      .then((r) => json<{ step: number; tracks: Track[] }>(r)),
  positions: async (start: number, end: number, step: number, classes: string[], signal?: AbortSignal, norads?: number[]): Promise<PositionsData> => {
    const ids = norads?.length ? `&norads=${norads.join(',')}` : '';
    const r = await fetch(`/api/positions?start=${start}&end=${end}&step=${step}&classes=${classes.join(',')}${ids}`, { signal });
    if (!r.ok) await json(r);
    return decodePositions(await r.arrayBuffer());
  },
  skytrack: (body: { norad: number; start: number; end: number; lon: number; lat: number; step: number }, signal?: AbortSignal) =>
    fetch('/api/skytrack', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal })
      .then((r) => json<{ t: number[]; az: number[]; el: number[]; range: number[] }>(r)),
  refresh: (force = false) => fetch(`/api/refresh?force=${force}`, { method: 'POST' }).then((r) => json<{ status: string; message?: string }>(r)),
};

export function decodeFreshness(buf: ArrayBuffer): FreshnessData {
  const dv = new DataView(buf);
  const hl = dv.getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
  let off = 4 + hl;
  const n = header.ncells as number;
  const ids = new Uint32Array(buf, off, n * 2);
  off += n * 8;
  const cells: string[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const hi = ids[2 * i].toString(16);
    const lo = ids[2 * i + 1].toString(16).padStart(8, '0');
    cells[i] = hi + lo;
  }
  const bits = new Uint8Array(buf, off, n * header.nbytes);
  return {
    w0: header.w0, w1: header.w1, binSec: header.bin_sec, nbins: header.nbins, nbytes: header.nbytes,
    ncells: n, res: header.res, assets: header.assets, satellites: header.satellites, mode: header.mode,
    computeMs: header.compute_ms, cells, bits,
  };
}

function h3Ids(ids: Uint32Array, n: number): string[] {
  const out: string[] = new Array(n);
  for (let i = 0; i < n; i++) out[i] = ids[2 * i].toString(16) + ids[2 * i + 1].toString(16).padStart(8, '0');
  return out;
}

export function decodeFreshTiles(buf: ArrayBuffer): FreshTilesResponse {
  const dv = new DataView(buf);
  const hl = dv.getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
  let idOff = 4 + hl;
  let bitOff = idOff + h.ncells * 8;
  const tiles: FreshTile[] = [];
  for (const t of h.tiles as { tile: string; k: number; res: number; n: number }[]) {
    const ids = new Uint32Array(buf, idOff, t.n * 2);
    const bits = new Uint8Array(buf, bitOff, t.n * h.nbytes);
    idOff += t.n * 8;
    bitOff += t.n * h.nbytes;
    tiles.push({ tile: t.tile, k: t.k, res: t.res, cells: h3Ids(ids, t.n), bits });
  }
  return {
    w0: h.w0, w1: h.w1, binSec: h.bin_sec, nbins: h.nbins, nbytes: h.nbytes, assets: h.assets,
    satellites: h.satellites, computeMs: h.compute_ms, computedCells: h.computed_cells, tiles,
  };
}

export function decodePositions(buf: ArrayBuffer): PositionsData {
  const dv = new DataView(buf);
  const hl = dv.getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
  let off = 4 + hl;
  const norads = new Uint32Array(buf.slice(off, off + header.ns * 4));
  off += header.ns * 4;
  const data = new Float32Array(buf.slice(off, off + header.ns * header.nt * 12));
  return { t0: header.t0, step: header.step, nt: header.nt, ns: header.ns, norads, data };
}

export function passesFromColumns(res: PassesResponse, sats: Map<number, Satellite>): Pass[] {
  const c = res.passes;
  const out: Pass[] = [];
  if (!res.count) return out;
  for (let i = 0; i < res.count; i++) {
    const norad = c.norad[i];
    const sat = sats.get(norad);
    if (!sat) continue;
    const si = Number(c.asset[i].split(':')[1]);
    const sensor = sat.sensors[si];
    if (!sensor) continue;
    out.push({
      id: i, asset: c.asset[i], norad, sensorIndex: si, sat, sensor,
      start: c.start[i], end: c.end[i], tca: c.tca[i], duration: c.duration[i], clipped: c.clipped[i],
      off_nadir: c.off_nadir[i], off_nadir_min: c.off_nadir_min[i], off_nadir_start: c.off_nadir_start[i],
      off_nadir_end: c.off_nadir_end[i], elevation: c.elevation[i], elevation_max: c.elevation_max[i],
      azimuth: c.azimuth[i], az_start: c.az_start[i], el_start: c.el_start[i], az_end: c.az_end[i],
      el_end: c.el_end[i], range_km: c.range_km[i], range_min_km: c.range_min_km[i],
      ground_dist_km: c.ground_dist_km[i], altitude_km: c.altitude_km[i], incidence: c.incidence[i],
      incidence_min: c.incidence_min[i], incidence_max: c.incidence_max[i], look: c.look[i],
      direction: c.direction[i], heading: c.heading[i], sun_el: c.sun_el[i], sun_az: c.sun_az[i],
      local_solar_time: c.local_solar_time[i], coverage: c.coverage[i], swath_coverage: c.swath_coverage[i],
      sub_lat: c.sub_lat[i], sub_lon: c.sub_lon[i], speed_kms: c.speed_kms[i], gsd_eff: c.gsd_eff[i],
      tle_epoch: c.tle_epoch[i], tle_age_days: c.tle_age_days[i],
    });
  }
  return out;
}
