// Screen-space level of detail for the freshness layer.
//
// The globe is covered by H3 "tiles". Starting from the 122 resolution-0 cells,
// every tile that is on screen is refined until its hexagons would be about
// `targetPx` wide on screen; the tile is then requested `k` levels finer (1..3),
// so one tile carries 7, 49 or 343 cells.
//
// Visibility and on-screen size come from a grid of screen samples that are
// unprojected to the ground, each with its local ground scale (km per pixel).
// That works at any zoom (tiles far larger than the screen), in tilted 3D views
// (foreshortening near the horizon makes far tiles coarse) and on the globe
// (the far side never receives a sample; the limb is strongly foreshortened).
import { cellToChildren, cellToLatLng, getHexagonEdgeLengthAvg, getRes0Cells, getResolution, latLngToCell, UNITS } from 'h3-js';
import type maplibregl from 'maplibre-gl';

export const MAX_CELL_RES = 9;
export const DETAIL_PX: Record<'coarse' | 'normal' | 'fine', number> = { coarse: 26, normal: 15, fine: 9 };
/** Cell budget per view for each detail setting (server compute + rendering). */
export const DETAIL_MAX_CELLS: Record<'coarse' | 'normal' | 'fine', number> = { coarse: 15000, normal: 26000, fine: 45000 };

export interface TileReq {
  tile: string;
  k: number;
  /** resolution of the cells it carries */
  res: number;
  key: string;
  /** angular distance (deg) of the tile centre from the map centre: fetch order */
  dist: number;
}

interface Sample {
  lat: number;
  lng: number;
  kmPerPx: number;
}

const D = Math.PI / 180;
const LOG_SQRT7 = Math.log(Math.sqrt(7));
const EDGE_KM = Array.from({ length: 16 }, (_, r) => getHexagonEdgeLengthAvg(r, UNITS.km));

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const s = Math.sin(((lat2 - lat1) * D) / 2) ** 2 + Math.cos(lat1 * D) * Math.cos(lat2 * D) * Math.sin(((lng2 - lng1) * D) / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(s)));
}

function ok(ll: maplibregl.LngLat | null | undefined): ll is maplibregl.LngLat {
  return !!ll && Number.isFinite(ll.lat) && Number.isFinite(ll.lng) && Math.abs(ll.lat) <= 90;
}

/** Ground samples of the viewport with their local scale. */
function screenSamples(map: maplibregl.Map, globe: boolean): Sample[] {
  const cv = map.getCanvas();
  const W = cv.clientWidth;
  const H = cv.clientHeight;
  const nx = 16;
  const ny = Math.max(6, Math.round((16 * H) / Math.max(W, 1)));
  const out: Sample[] = [];
  const c = map.getCenter();
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = (i / nx) * W;
      const y = (j / ny) * H;
      const a = map.unproject([x, y]);
      if (!ok(a)) continue;
      // On the globe, unprojecting outside the disc clamps to the limb: drop points
      // that land on the far hemisphere.
      if (globe && haversineKm(a.lat, a.lng, c.lat, c.lng) > 0.5 * Math.PI * 6371) continue;
      const bx = map.unproject([x + 1, y]);
      const by = map.unproject([x, y + 1]);
      const dx = ok(bx) ? haversineKm(a.lat, a.lng, bx.lat, bx.lng) : NaN;
      const dy = ok(by) ? haversineKm(a.lat, a.lng, by.lat, by.lng) : NaN;
      const k = Math.max(Number.isFinite(dx) ? dx : 0, Number.isFinite(dy) ? dy : 0);
      if (!(k > 0)) continue;
      out.push({ lat: a.lat, lng: ((a.lng + 540) % 360) - 180, kmPerPx: k });
    }
  }
  return out;
}

function walk(map: maplibregl.Map, samples: Sample[], targetPx: number, falloff: number, maxDist: number): TileReq[] {
  const cv = map.getCanvas();
  const W = cv.clientWidth;
  const H = cv.clientHeight;
  const c = map.getCenter();
  // Per resolution: cells containing a sample -> finest km/px seen in them.
  const hit: Map<string, number>[] = [];
  const hits = (res: number) => {
    let m = hit[res];
    if (!m) {
      m = new Map();
      for (const s of samples) {
        const cell = latLngToCell(s.lat, s.lng, res);
        const prev = m.get(cell);
        if (prev == null || s.kmPerPx < prev) m.set(cell, s.kmPerPx);
      }
      hit[res] = m;
    }
    return m;
  };
  const localScale = (lat: number, lng: number): number | null => {
    const shift = Math.round((c.lng - lng) / 360) * 360;
    const p = map.project([lng + shift, lat]);
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || p.x < 0 || p.y < 0 || p.x > W || p.y > H) return null;
    const a = map.unproject([p.x, p.y]);
    const b = map.unproject([p.x + 1, p.y]);
    if (!ok(a) || !ok(b)) return null;
    // On the globe a far-side point projects onto the disc: it must unproject back to itself.
    if (haversineKm(a.lat, a.lng, lat, lng) > 50 + 10 * haversineKm(a.lat, a.lng, b.lat, b.lng)) return null;
    const k = haversineKm(a.lat, a.lng, b.lat, b.lng);
    return k > 0 ? k : null;
  };
  const stack = getRes0Cells().slice();
  const out: TileReq[] = [];
  let guard = 0;
  while (stack.length && guard++ < 60000) {
    const tile = stack.pop()!;
    const res = getResolution(tile);
    const [clat, clng] = cellToLatLng(tile);
    let kmPerPx = hits(res).get(tile) ?? null;
    if (kmPerPx == null) kmPerPx = localScale(clat, clng);
    if (kmPerPx == null) continue; // not on screen
    const px = (2 * EDGE_KM[res]) / kmPerPx; // hexagon diameter on screen
    // Foveated budget: targets grow away from the centre of the view when needed.
    const dist = haversineKm(c.lat, c.lng, clat, clng) / 111.195;
    const target = targetPx * (1 + falloff * Math.min(1, dist / maxDist));
    const want = Math.round(Math.log(px / target) / LOG_SQRT7);
    if (want > 3 && res + 4 <= MAX_CELL_RES) {
      stack.push(...cellToChildren(tile, res + 1));
      continue;
    }
    let k = Math.max(1, Math.min(3, want));
    if (res + k > MAX_CELL_RES) k = MAX_CELL_RES - res;
    if (k < 1) continue;
    out.push({ tile, k, res: res + k, key: `${tile}:${k}`, dist });
  }
  return out;
}

/**
 * Tiles to request for the current camera, nearest first, within ``maxCells``.
 * Over budget, detail is first reduced towards the edges of the view (foveated),
 * then uniformly.
 */
export function selectTiles(map: maplibregl.Map, globe: boolean, targetPx: number, maxCells = 26000): TileReq[] {
  const samples = screenSamples(map, globe);
  if (!samples.length) return [];
  const c = map.getCenter();
  const maxDist = Math.max(1e-3, ...samples.map((s) => haversineKm(c.lat, c.lng, s.lat, s.lng) / 111.195));
  const count = (ts: TileReq[]) => ts.reduce((a, t) => a + 7 ** t.k, 0);
  let out: TileReq[] = [];
  for (const falloff of [0, 0.6, 1.2, 2.5, 5]) {
    out = walk(map, samples, targetPx, falloff, maxDist);
    if (count(out) <= maxCells) return out.sort((a, b) => a.dist - b.dist);
  }
  let px = targetPx;
  for (let i = 0; i < 6 && count(out) > maxCells; i++) {
    px *= 1.3;
    out = walk(map, samples, px, 5, maxDist);
  }
  return out.sort((a, b) => a.dist - b.dist);
}
