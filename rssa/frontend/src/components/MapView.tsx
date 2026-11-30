import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl, { type StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MapboxOverlay } from '@deck.gl/mapbox';
import { COORDINATE_SYSTEM, type Layer, type PickingInfo } from '@deck.gl/core';
import { H3HexagonLayer } from '@deck.gl/geo-layers';
import { BitmapLayer, LineLayer, PathLayer, PolygonLayer, ScatterplotLayer, SolidPolygonLayer, TextLayer } from '@deck.gl/layers';
import { api, type Satellite, type Track } from '../api';

// deck.gl positions
type Pos = [number, number] | [number, number, number];
import { getFreshAges } from '../freshness';
import { DETAIL_MAX_CELLS, DETAIL_PX, selectTiles } from '../lod';
import { positionAt, usePositions } from '../hooks';
import { mapBridge } from '../mapBridge';
import { effectiveThresholds, satPasses, sensorPasses, useStore, type Basemap } from '../store';
import { categorize, snapAt, SPACE_COLOR, SPACE_LABEL, useSpaceSnapshot } from '../space';
import { circlePolygon, FRESH_COLORS, FRESH_HORIZON_H, fmtDuration, fmtUtc, STALE_COLOR, TYPE_COLOR, TYPE_LABEL } from '../util';

const STYLES: Record<Basemap, string | StyleSpecification> = {
  dark: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
  light: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
  streets: 'https://tiles.openfreemap.org/styles/liberty',
  satellite: {
    version: 8,
    sources: {
      s2: {
        type: 'raster',
        tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2023_3857/default/g/{z}/{y}/{x}.jpg'],
        tileSize: 256,
        maxzoom: 14,
        attribution:
          '<a href="https://s2maps.eu" target="_blank">Sentinel-2 cloudless</a> by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2023)',
      },
    },
    layers: [{ id: 's2', type: 'raster', source: 's2' }],
  },
};

const SEL_COLORS: [number, number, number][] = [
  [34, 211, 238], [250, 204, 21], [244, 114, 182], [163, 230, 53], [251, 146, 60], [196, 181, 253],
  [45, 212, 191], [253, 164, 175],
];

function primaryType(sat: Satellite, types: string[]): string {
  const s = sat.sensors.find((x) => types.includes(x.type)) ?? sat.sensors[0];
  return s?.type ?? 'unknown';
}

function sunSubpoint(t: number): [number, number] {
  const jd = t / 86400 + 2440587.5;
  const n = jd - 2451545.0;
  const D = Math.PI / 180;
  const L = (280.46 + 0.9856474 * n) * D;
  const g = (357.528 + 0.9856003 * n) * D;
  const lam = L + (1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D;
  const eps = (23.439 - 0.0000004 * n) * D;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const T = n / 36525;
  const gmst = ((280.46061837 + 360.98564736629 * n + 0.000387933 * T * T) % 360) * D;
  let lon = (ra - gmst) / D;
  lon = ((((lon + 180) % 360) + 360) % 360) - 180;
  return [lon, dec / D];
}

function nightImage(t: number): HTMLCanvasElement {
  const W = 360;
  const H = 180;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  const [slon, slat] = sunSubpoint(t);
  const D = Math.PI / 180;
  const sx = Math.cos(slat * D) * Math.cos(slon * D);
  const sy = Math.cos(slat * D) * Math.sin(slon * D);
  const sz = Math.sin(slat * D);
  for (let j = 0; j < H; j++) {
    const lat = (90 - (j + 0.5)) * D;
    for (let i = 0; i < W; i++) {
      const lon = (-180 + i + 0.5) * D;
      const el = Math.asin(Math.cos(lat) * Math.cos(lon) * sx + Math.cos(lat) * Math.sin(lon) * sy + Math.sin(lat) * sz) / D;
      // civil/nautical/astronomical twilight shading
      const a = el > 0 ? 0 : el > -6 ? 60 : el > -12 ? 95 : el > -18 ? 120 : 140;
      const o = (j * W + i) * 4;
      img.data[o] = 2;
      img.data[o + 1] = 6;
      img.data[o + 2] = 23;
      img.data[o + 3] = a;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

const D2R = Math.PI / 180;
/** Great-circle distance in km. */
function gcKm(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const a = Math.sin(((lat2 - lat1) * D2R) / 2) ** 2 + Math.cos(lat1 * D2R) * Math.cos(lat2 * D2R) * Math.sin(((lon2 - lon1) * D2R) / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(a)));
}
/** Point at fraction f along the great circle from (lon1, lat1) to (lon2, lat2). */
function slerpLL(lon1: number, lat1: number, lon2: number, lat2: number, f: number): [number, number] {
  if (f <= 0) return [lon1, lat1];
  if (f >= 1) return [lon2, lat2];
  const p1 = [Math.cos(lat1 * D2R) * Math.cos(lon1 * D2R), Math.cos(lat1 * D2R) * Math.sin(lon1 * D2R), Math.sin(lat1 * D2R)];
  const p2 = [Math.cos(lat2 * D2R) * Math.cos(lon2 * D2R), Math.cos(lat2 * D2R) * Math.sin(lon2 * D2R), Math.sin(lat2 * D2R)];
  const d = Math.acos(Math.max(-1, Math.min(1, p1[0] * p2[0] + p1[1] * p2[1] + p1[2] * p2[2])));
  if (d < 1e-9) return [lon1, lat1];
  const a = Math.sin((1 - f) * d) / Math.sin(d);
  const b = Math.sin(f * d) / Math.sin(d);
  const x = a * p1[0] + b * p2[0];
  const y = a * p1[1] + b * p2[1];
  const z = a * p1[2] + b * p2[2];
  let lon = Math.atan2(y, x) / D2R;
  // keep longitudes continuous with the first point (strips never cross ±180 within a run)
  if (lon - lon1 > 180) lon -= 360;
  if (lon - lon1 < -180) lon += 360;
  return [lon, Math.atan2(z, Math.hypot(x, y)) / D2R];
}

/**
 * On the globe, flat layers (area, swaths, ground tracks) are drawn over the globe's depth
 * buffer (they z-fight with its surface otherwise), so geometry on the far side must be
 * dropped on the CPU. Returns a "visible from the camera" test (always true off the globe).
 */
function horizonTest(map: maplibregl.Map | null, globe: boolean): (lon: number, lat: number) => boolean {
  if (!globe || !map) return () => true;
  const tr = (map as unknown as { transform?: { isLocationOccluded?: (ll: maplibregl.LngLat) => boolean } }).transform;
  if (tr && typeof tr.isLocationOccluded === 'function') {
    return (lon, lat) => {
      try {
        return !tr.isLocationOccluded!(new maplibregl.LngLat(lon, lat));
      } catch {
        return true;
      }
    };
  }
  // fallback: angular distance from the view centre against the horizon (pitch ignored)
  const c = map.getCenter();
  const rpx = 128 * 2 ** map.getZoom();
  const d = 1 + (1.5 * map.getContainer().clientHeight) / rpx;
  const cosH = Math.cos(Math.acos(1 / d));
  const D = Math.PI / 180;
  const cx = Math.cos(c.lat * D) * Math.cos(c.lng * D), cy = Math.cos(c.lat * D) * Math.sin(c.lng * D), cz = Math.sin(c.lat * D);
  return (lon, lat) => Math.cos(lat * D) * Math.cos(lon * D) * cx + Math.cos(lat * D) * Math.sin(lon * D) * cy + Math.sin(lat * D) * cz > cosH;
}

const esc = (x: string | null | undefined) =>
  String(x ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

// Time of the last map click consumed by a drawing tool (deck pick handlers ignore it).
let lastDrawClick = 0;

interface Draft {
  pts: [number, number][];
  cursor: [number, number] | null;
  rectStart: [number, number] | null;
}

export default function MapView() {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);
  const draftRef = useRef<Draft>({ pts: [], cursor: null, rectStart: null });
  const [draftVer, setDraftVer] = useState(0);
  const [activeTrack, setActiveTrack] = useState<Track | null>(null);
  const showNight = useStore((s) => s.showNight);

  const view = useStore((s) => s.view);
  const basemap = useStore((s) => s.basemap);
  const altScale = useStore((s) => s.altScale);
  const aoi = useStore((s) => s.aoi);
  const drawMode = useStore((s) => s.drawMode);
  const playhead = useStore((s) => s.playhead);
  const fresh = useStore((s) => s.fresh);
  const satellites = useStore((s) => s.satellites);
  const satMap = useStore((s) => s.satMap);
  const filters = useStore((s) => s.filters);
  const classes = useStore((s) => s.classes);
  const selected = useStore((s) => s.selected);
  const tracks = useStore((s) => s.tracks);
  const passes = useStore((s) => s.passes);
  const activePass = useStore((s) => s.activePass);
  const hoverPass = useStore((s) => s.hoverPass);
  const showLabels = useStore((s) => s.showLabels);
  const flyTo = useStore((s) => s.flyTo);
  const set = useStore((s) => s.set);
  const positions = usePositions();
  const space = useStore((s) => s.space);
  // bumps when the camera stops: the globe's far-side culling depends on it
  const [camKey, setCamKey] = useState(0);
  const snap = useSpaceSnapshot(space.enabled);
  const cats = useMemo(() => categorize(satellites), [satellites]);
  const bump = () => setDraftVer((v) => v + 1);

  // ------------------------------------------------------------ map init
  useEffect(() => {
    const map = new maplibregl.Map({
      container: containerRef.current!,
      style: STYLES[useStore.getState().basemap],
      center: [30, 20],
      zoom: 1.6,
      maxPitch: 0,
      attributionControl: { compact: true },
      canvasContextAttributes: { antialias: true },
    });
    mapRef.current = map;
    mapBridge.map = map;
    if (import.meta.env.DEV) (window as unknown as { __map: maplibregl.Map }).__map = map;
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
    map.dragRotate.disable();
    map.touchZoomRotate.disableRotation();
    // MapLibre's globe leaves back-face culling on; deck geometry has mixed winding, so turn it off
    const overlay = new MapboxOverlay({ interleaved: true, layers: [], pickingRadius: 6, parameters: { cullMode: 'none' } });
    overlayRef.current = overlay;
    map.addControl(overlay as unknown as maplibregl.IControl);
    const report = () => {
      const b = map.getBounds();
      set({ mapZoom: map.getZoom(), mapBounds: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] });
    };
    map.on('moveend', report);
    map.on('moveend', () => setCamKey((k) => k + 1));
    map.on('load', report);
    // the style applies its own projection right after 'style.load': re-apply ours a tick later,
    // and make sure once the map has settled
    const ensureProjection = () => {
      const want = useStore.getState().view === 'globe' ? 'globe' : 'mercator';
      if ((map.getProjection()?.type ?? 'mercator') !== want) {
        try {
          map.setProjection({ type: want });
        } catch { /* style not ready */ }
      }
    };
    map.on('style.load', () => window.setTimeout(() => applyView.current(), 0));
    map.on('load', ensureProjection);
    map.on('idle', ensureProjection);

    // ---- drawing handlers (read live state from the store)
    const ll = (e: maplibregl.MapMouseEvent): [number, number] => [e.lngLat.lng, e.lngLat.lat];
    map.on('click', (e) => {
      const st = useStore.getState();
      const d = draftRef.current;
      if (st.drawMode) lastDrawClick = performance.now();
      if (st.drawMode === 'polygon') {
        const p = ll(e);
        if (d.pts.length >= 3) {
          const f = map.project(d.pts[0]);
          if (Math.hypot(f.x - e.point.x, f.y - e.point.y) < 10) {
            finishPolygon();
            return;
          }
        }
        d.pts.push(p);
        bump();
      } else if (st.drawMode === 'pin') {
        st.set({ aoi: { type: 'circle', center: ll(e), radius_km: st.pinRadiusKm }, drawMode: null });
      }
    });
    map.on('dblclick', (e) => {
      if (useStore.getState().drawMode === 'polygon') {
        e.preventDefault();
        finishPolygon();
      }
    });
    const fmtDeg = (v: number, pos: string, neg: string) => {
      const a = Math.abs(v), d = Math.floor(a);
      return `${d}° ${((a - d) * 60).toFixed(2).padStart(5, '0')}′ ${v >= 0 ? pos : neg}`;
    };
    map.on('mousemove', (e) => {
      const el = document.getElementById('coords');
      if (el) {
        el.textContent = '';
        const l1 = document.createElement('div');
        l1.textContent = `${fmtDeg(e.lngLat.lat, 'N', 'S')}  ${fmtDeg(e.lngLat.lng, 'E', 'W')}`;
        const l2 = document.createElement('div');
        l2.className = 'sub';
        l2.textContent = `${e.lngLat.lat.toFixed(4)}, ${e.lngLat.lng.toFixed(4)}`;
        el.append(l1, l2);
        el.classList.add('on');
      }
    });
    map.on('mousemove', (e) => {
      const st = useStore.getState();
      if (st.drawMode === 'polygon' || st.drawMode === 'rectangle') {
        draftRef.current.cursor = ll(e);
        bump();
      }
    });
    map.on('mousedown', (e) => {
      if (useStore.getState().drawMode === 'rectangle') {
        e.preventDefault();
        map.dragPan.disable();
        draftRef.current.rectStart = ll(e);
        draftRef.current.cursor = ll(e);
        bump();
      }
    });
    map.on('mouseup', (e) => {
      const st = useStore.getState();
      const d = draftRef.current;
      if (st.drawMode === 'rectangle' && d.rectStart) {
        const [x0, y0] = d.rectStart;
        const [x1, y1] = ll(e);
        map.dragPan.enable();
        d.rectStart = null;
        d.cursor = null;
        if (Math.abs(x1 - x0) > 1e-4 && Math.abs(y1 - y0) > 1e-4) {
          const w = Math.min(x0, x1), e2 = Math.max(x0, x1), s = Math.min(y0, y1), n = Math.max(y0, y1);
          st.set({ aoi: { type: 'polygon', coordinates: [[w, s], [e2, s], [e2, n], [w, n]] }, drawMode: null });
        }
        bump();
      }
    });
    function finishPolygon() {
      const d = draftRef.current;
      let pts = d.pts.slice();
      // dblclick adds the last vertex twice
      while (pts.length > 1) {
        const a = pts[pts.length - 1];
        const b = pts[pts.length - 2];
        if (Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9) pts = pts.slice(0, -1);
        else break;
      }
      if (pts.length >= 3) useStore.getState().set({ aoi: { type: 'polygon', coordinates: pts }, drawMode: null });
      d.pts = [];
      d.cursor = null;
      bump();
    }
    const onKey = (ev: KeyboardEvent) => {
      const st = useStore.getState();
      if (!st.drawMode) return;
      if ((ev.target as HTMLElement)?.tagName === 'INPUT') return;
      const d = draftRef.current;
      if (ev.key === 'Escape') {
        d.pts = [];
        d.cursor = null;
        d.rectStart = null;
        map.dragPan.enable();
        st.set({ drawMode: null });
        bump();
      } else if (ev.key === 'Enter' && st.drawMode === 'polygon') {
        finishPolygon();
      } else if (ev.key === 'Backspace' && st.drawMode === 'polygon') {
        d.pts.pop();
        bump();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      map.remove();
      mapRef.current = null;
      if (mapBridge.map === map) mapBridge.map = null;
    };
  }, [set]);

  // ------------------------------------------------------- drawing state
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = drawMode ? 'crosshair' : '';
    if (drawMode) map.doubleClickZoom.disable();
    else map.doubleClickZoom.enable();
    if (!drawMode) {
      draftRef.current = { pts: [], cursor: null, rectStart: null };
      bump();
    }
  }, [drawMode]);

  // ------------------------------------------------------- basemap & view
  const applyView = useRef<() => void>(() => {});
  applyView.current = () => {
    const map = mapRef.current;
    if (!map) return;
    const v = useStore.getState().view;
    try {
      map.setProjection({ type: v === 'globe' ? 'globe' : 'mercator' });
    } catch (e) {
      if (import.meta.env.DEV) console.warn('setProjection failed', e);
    }
    if (v === '2d') {
      map.setMaxPitch(0);
      map.dragRotate.disable();
      map.touchZoomRotate.disableRotation();
      map.easeTo({ pitch: 0, bearing: 0, duration: 600 });
    } else {
      map.setMaxPitch(85);
      map.dragRotate.enable();
      map.touchZoomRotate.enableRotation();
      if (v === '3d') map.easeTo({ pitch: 55, duration: 800 });
      else {
        // frame the whole globe plus the compressed GEO ring: globe radius ≈ 128·2^zoom px
        const c = map.getContainer();
        const fit = Math.log2((0.3 * Math.min(c.clientWidth, c.clientHeight)) / 128);
        map.easeTo({ pitch: 0, zoom: map.getZoom() < 4.5 ? Math.min(1.7, fit) : map.getZoom(), duration: 800 });
      }
    }
  };
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (map.isStyleLoaded()) applyView.current();
  }, [view]);
  const firstStyle = useRef(true);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (firstStyle.current) {
      firstStyle.current = false;
      return;
    }
    map.setStyle(STYLES[basemap]);
  }, [basemap]);
  // ---------------------------------------------- freshness level of detail
  const detail = useStore((s) => s.fresh.detail);
  const freshOn = useStore((s) => s.fresh.enabled);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !freshOn) return;
    let timer = 0;
    let last = '';
    const update = () => {
      let tiles;
      try {
        tiles = selectTiles(map, useStore.getState().view === 'globe', DETAIL_PX[detail], DETAIL_MAX_CELLS[detail]);
      } catch {
        return; // camera not ready yet
      }
      const key = tiles.map((t) => t.key).join(',');
      if (key !== last) {
        last = key;
        set({ freshTiles: tiles });
      }
    };
    const onMove = () => {
      if (!timer) timer = window.setTimeout(() => {
        timer = 0;
        update();
      }, 180);
    };
    map.on('move', onMove);
    map.on('moveend', update);
    map.on('resize', update);
    map.on('load', update);
    map.on('style.load', update);
    update();
    return () => {
      window.clearTimeout(timer);
      map.off('move', onMove);
      map.off('moveend', update);
      map.off('resize', update);
      map.off('load', update);
      map.off('style.load', update);
    };
  }, [detail, view, freshOn, set]);

  const fitAoi = useStore((s) => s.fitAoi);
  useEffect(() => {
    const map = mapRef.current;
    const a = useStore.getState().aoi;
    if (!fitAoi || !map || !a) return;
    const ring = a.type === 'circle' ? circlePolygon(a.center![0], a.center![1], Math.max(a.radius_km ?? 0, 2)) : a.coordinates!;
    const xs = ring.map((p) => p[0]);
    const ys = ring.map((p) => p[1]);
    map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: 80, maxZoom: 11, duration: 900 });
  }, [fitAoi]);
  useEffect(() => {
    if (!flyTo || !mapRef.current) return;
    mapRef.current.flyTo({ center: [flyTo.lon, flyTo.lat], zoom: flyTo.zoom ?? Math.max(mapRef.current.getZoom(), 5), duration: 1200 });
  }, [flyTo]);

  // ------------------------------------------- active pass high-res track
  const pass = useMemo(() => passes.find((p) => p.id === (hoverPass ?? activePass)) ?? null, [passes, activePass, hoverPass]);
  const active = useMemo(() => passes.find((p) => p.id === activePass) ?? null, [passes, activePass]);
  useEffect(() => {
    const pass = active;
    if (!pass) {
      setActiveTrack(null);
      return;
    }
    const ac = new AbortController();
    const a = pass.start - 120;
    const b = pass.end + 120;
    api.tracks([pass.norad], a, b, Math.max(2, (b - a) / 200), ac.signal)
      .then((r) => setActiveTrack(r.tracks[0] ?? null))
      .catch(() => { /* ignore */ });
    return () => ac.abort();
  }, [active?.norad, active?.start, active?.end]); // eslint-disable-line react-hooks/exhaustive-deps

  // ------------------------------------------------------------- layers
  const is3d = view !== '2d';
  const zOf = (altKm: number) => (is3d ? altKm * 1000 * altScale : 0);

  const visibleNorads = useMemo(() => {
    const out = new Set<number>();
    for (const s of satellites) {
      if (!classes.includes(s.class)) continue;
      if (!satPasses(s, filters)) continue;
      if (!s.sensors.some((sn) => sensorPasses(s, sn, filters))) continue;
      out.add(s.norad);
    }
    return out;
  }, [satellites, classes, filters]);

  // ---- whole-catalogue cloud at the playhead (binary attributes for deck.gl)
  const cloud = useMemo(() => {
    if (!snap || !space.enabled || snap.a.length !== satellites.length * 3) return null;
    const n = satellites.length;
    const pos = new Float32Array(n * 3);
    const col = new Uint8Array(n * 4);
    const idx = new Int32Array(n);
    const onServer = new Set<number>(positions ? Array.from(positions.norads) : []);
    const q = [0, 0, 0];
    const z = is3d ? 1000 * altScale : 0;
    let k = 0;
    for (let i = 0; i < n; i++) {
      const c = cats[i];
      if (!space.cats[c]) continue;
      const sat = satellites[i];
      if (c === 'eo' && !visibleNorads.has(sat.norad)) continue;
      if (onServer.has(sat.norad)) continue; // drawn with a reticle from server positions
      if (!snapAt(snap, i, playhead, q)) continue;
      pos[k * 3] = q[0];
      pos[k * 3 + 1] = q[1];
      pos[k * 3 + 2] = q[2] * z;
      const rgb = SPACE_COLOR[c];
      col[k * 4] = rgb[0];
      col[k * 4 + 1] = rgb[1];
      col[k * 4 + 2] = rgb[2];
      col[k * 4 + 3] = 235;
      idx[k] = i;
      k++;
    }
    return { length: k, pos, col, idx, alt: (j: number) => (z ? pos[j * 3 + 2] / z : NaN) };
  }, [snap, space.enabled, space.cats, satellites, cats, visibleNorads, positions, playhead, is3d, altScale]);

  const freshBin = fresh.data ? Math.floor((playhead - fresh.data.w0) / fresh.data.binSec) : 0;
  const thresholds = effectiveThresholds(fresh, playhead);
  const freshAges = useMemo(() => {
    const d = fresh.data;
    if (!d || !fresh.enabled) return null;
    return getFreshAges(d, playhead, fresh.mode, thresholds);
    // recompute only when the playhead moves to another bin
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh.data, fresh.enabled, fresh.mode, thresholds, freshBin]);

  const nightBucket = Math.floor(playhead / 300);
  const nightCanvas = useMemo(() => (showNight ? nightImage(nightBucket * 300) : null), [nightBucket, showNight]);

  // ---- selected satellites: swath strips and ground tracks (only when tracks or styling change,
  // not on every playhead tick: on the globe the strips are densified and cost more to tessellate)
  const trackGeom = useMemo(() => {
    const selColor = new Map<number, [number, number, number]>();
    selected.forEach((n, i) => selColor.set(n, SEL_COLORS[i % SEL_COLORS.length]));
    const globe = view === 'globe';
    const vis = horizonTest(mapRef.current, globe);
    const stripPolys: { polygon: number[][]; color: [number, number, number, number] }[] = [];
    const trackPaths: { path: number[][]; color: [number, number, number, number]; width: number; ground: boolean }[] = [];
    const st = useStore.getState().filters;
    const addStrips = (tr: Track, color: [number, number, number], strong: boolean) => {
      const sat = satMap.get(tr.norad);
      for (const sn of tr.sensors) {
        const sensor = sat?.sensors.find((x) => x.asset === sn.asset);
        const pairs: [string, string, number][] = [];
        if (sn.edges.for_left) pairs.push(['for_left', 'for_right', strong ? 46 : 26]);
        if (sn.edges.swath_left) pairs.push(['swath_left', 'swath_right', strong ? 110 : 70]);
        if (sn.edges.right_near) pairs.push(['right_near', 'right_far', strong ? 90 : 55]);
        if (sn.edges.left_near) pairs.push(['left_near', 'left_far', strong ? 90 : 55]);
        for (const [la, lb, alpha] of pairs) {
          const A = sn.edges[la];
          const B = sn.edges[lb];
          const n = tr.t.length;
          let run: number[] = [];
          const flush = () => {
            if (run.length >= 2) {
              // On the globe, flat triangles a swath wide cut below the curved surface:
              // split the strip into lanes ≤ ~150 km wide and densify along track.
              const c: [number, number, number, number] = [color[0], color[1], color[2], alpha];
              if (!globe) {
                const left = run.map((i) => [A.lon[i], A.lat[i]]);
                const right = run.map((i) => [B.lon[i], B.lat[i]]).reverse();
                stripPolys.push({ polygon: [...left, ...right], color: c });
              } else {
                // densify along track, then split across track: triangles ≤ ~150 km
                const ea: [number, number][] = [];
                const eb: [number, number][] = [];
                let lanes = 1;
                for (let r = 0; r < run.length; r++) {
                  const i = run[r];
                  lanes = Math.max(lanes, Math.ceil(gcKm(A.lon[i], A.lat[i], B.lon[i], B.lat[i]) / 150));
                  if (r === 0) {
                    ea.push([A.lon[i], A.lat[i]]);
                    eb.push([B.lon[i], B.lat[i]]);
                    continue;
                  }
                  const h = run[r - 1];
                  const sub = Math.min(8, Math.max(1, Math.ceil(Math.max(gcKm(A.lon[h], A.lat[h], A.lon[i], A.lat[i]), gcKm(B.lon[h], B.lat[h], B.lon[i], B.lat[i])) / 150)));
                  for (let q = 1; q <= sub; q++) {
                    ea.push(slerpLL(A.lon[h], A.lat[h], A.lon[i], A.lat[i], q / sub));
                    eb.push(slerpLL(B.lon[h], B.lat[h], B.lon[i], B.lat[i], q / sub));
                  }
                }
                lanes = Math.min(lanes, 24);
                for (let k = 0; k < lanes; k++) {
                  const left = ea.map((a, j) => slerpLL(a[0], a[1], eb[j][0], eb[j][1], k / lanes));
                  const right = ea.map((a, j) => slerpLL(a[0], a[1], eb[j][0], eb[j][1], (k + 1) / lanes)).reverse();
                  stripPolys.push({ polygon: [...left, ...right], color: c });
                }
              }
            }
            run = [];
          };
          for (let i = 0; i < n; i++) {
            const dark = sensor?.daylight && st.daylightOnly && tr.sun_el[i] < st.sunMin - 5;
            const jump = run.length && (Math.abs(A.lon[i] - A.lon[run[run.length - 1]]) > 90 || Math.abs(B.lon[i] - B.lon[run[run.length - 1]]) > 90 || Math.abs(A.lon[i] - B.lon[i]) > 90);
            const hidden = globe && (!vis(A.lon[i], A.lat[i]) || !vis(B.lon[i], B.lat[i]));
            if (dark || jump || hidden) {
              flush();
              if (dark || hidden) continue;
            }
            run.push(i);
            if (run.length >= 40) {
              const last = run[run.length - 1];
              flush();
              run.push(last);
            }
          }
          flush();
        }
      }
    };
    for (const tr of tracks) {
      const color = selColor.get(tr.norad) ?? [255, 255, 255];
      addStrips(tr, color, false);
      // ground track split at the antimeridian / playhead
      const parts: number[][][] = [[]];
      const orbit: number[][][] = [[]];
      for (let i = 0; i < tr.t.length; i++) {
        const p = [tr.lon[i], tr.lat[i]];
        const cur = parts[parts.length - 1];
        if (cur.length && Math.abs(p[0] - cur[cur.length - 1][0]) > 180) {
          parts.push([]);
          orbit.push([]);
        }
        if (vis(p[0], p[1])) parts[parts.length - 1].push(p);
        else if (cur.length) parts.push([]);
        orbit[orbit.length - 1].push([tr.lon[i], tr.lat[i], zOf(tr.alt[i])]);
      }
      for (const p of parts) if (p.length > 1) trackPaths.push({ path: p, color: [color[0], color[1], color[2], 170], width: 1.4, ground: true });
      if (is3d) for (const p of orbit) if (p.length > 1) trackPaths.push({ path: p, color: [color[0], color[1], color[2], 230], width: 1.8, ground: false });
    }
    if (activeTrack) {
      const color: [number, number, number] = [255, 255, 255];
      addStrips(activeTrack, color, true);
      const parts: number[][][] = [[]];
      for (let i = 0; i < activeTrack.t.length; i++) {
        const p = [activeTrack.lon[i], activeTrack.lat[i], zOf(activeTrack.alt[i])];
        const cur = parts[parts.length - 1];
        if (cur.length && Math.abs(p[0] - cur[cur.length - 1][0]) > 180) parts.push([]);
        parts[parts.length - 1].push(p);
      }
      for (const p of parts) if (p.length > 1) trackPaths.push({ path: p, color: [255, 255, 255, 255], width: 3, ground: !is3d });
    }
    return { selColor, stripPolys, trackPaths };
  }, [selected, tracks, activeTrack, satMap, filters, view, is3d, altScale, view === 'globe' ? camKey : 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const layers = useMemo(() => {
    // flat layers: on the globe draw over its depth buffer (far side is culled on the CPU)
    const onGlobe = view === 'globe';
    const SURFACE = onGlobe ? { cullMode: 'none' as const, depthWriteEnabled: false, depthCompare: 'always' as const } : { cullMode: 'none' as const, depthWriteEnabled: false };
    const visL = horizonTest(mapRef.current, onGlobe);
    const L: Layer[] = [];
    if (nightCanvas && view !== 'globe') {
      L.push(new BitmapLayer({
        id: 'night',
        image: nightCanvas,
        bounds: [-180, -90, 180, 90],
        _imageCoordinateSystem: COORDINATE_SYSTEM.LNGLAT,
        parameters: { cullMode: 'none', depthWriteEnabled: false },
        pickable: false,
      }));
    }
    // ---- freshness (one layer per H3 resolution: level of detail mixes them)
    if (fresh.enabled && fresh.data && freshAges) {
      const d = fresh.data;
      const bk = freshAges.buckets;
      const nThr = thresholds.length;
      const alpha = Math.round(fresh.opacity * 255);
      const groups = new Map<number, number[]>();
      for (let i = 0; i < d.ncells; i++) {
        const r = d.cellRes ? d.cellRes[i] : d.res;
        let g = groups.get(r);
        if (!g) groups.set(r, (g = []));
        g.push(i);
      }
      for (const [r, idx] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
        L.push(new H3HexagonLayer<number>({
          id: `freshness-r${r}`,
          data: idx,
          getHexagon: (i: number) => d.cells[i],
          getFillColor: (i: number) => {
            const b = bk[i];
            if (b >= nThr) return [STALE_COLOR[0], STALE_COLOR[1], STALE_COLOR[2], Math.round(alpha * 0.35)];
            const c = FRESH_COLORS[Math.min(b, FRESH_COLORS.length - 1)];
            return [c[0], c[1], c[2], alpha];
          },
          filled: true,
          stroked: false,
          extruded: false,
          // Instanced hexagons are only exact in Web Mercator.
          highPrecision: view === 'globe' ? true : 'auto',
          coverage: view === 'globe' ? 1 : 0.97,
          pickable: true,
          autoHighlight: true,
          highlightColor: [255, 255, 255, 60],
          updateTriggers: { getFillColor: [freshAges, fresh.opacity] },
          // On the globe, flat hexagons dip below the curved surface and would fail the
          // depth test; LOD never selects far-side tiles, so depth testing can be off.
          parameters: view === 'globe' ? { cullMode: 'none', depthWriteEnabled: false, depthCompare: 'always' } : { cullMode: 'none', depthWriteEnabled: false },
          onClick: (info: PickingInfo) => {
            if (performance.now() - lastDrawClick < 400 || useStore.getState().drawMode) return;
            const i = info.object as number | undefined;
            if (i != null) set({ cellQuery: { h3: d.cells[i], x: info.x, y: info.y } });
          },
        }));
      }
    }

    const { selColor, stripPolys, trackPaths } = trackGeom;
    if (stripPolys.length) {
      L.push(new SolidPolygonLayer({
        id: 'strips',
        data: stripPolys,
        getPolygon: (d: { polygon: number[][] }) => d.polygon as Pos[],
        getFillColor: (d: { color: [number, number, number, number] }) => d.color,
        parameters: SURFACE,
        pickable: false,
      }));
    }
    if (trackPaths.length) {
      for (const ground of [true, false]) {
        const data = trackPaths.filter((d) => d.ground === ground);
        if (!data.length) continue;
        L.push(new PathLayer({
          id: ground ? 'tracks' : 'orbits',
          data,
          getPath: (d: { path: number[][] }) => d.path as Pos[],
          getColor: (d: { color: [number, number, number, number] }) => d.color,
          getWidth: (d: { width: number }) => d.width,
          widthUnits: 'pixels',
          capRounded: true,
          jointRounded: true,
          pickable: false,
          ...(ground ? { parameters: SURFACE } : {}),
        }));
      }
    }

    // ---- AOI
    const aoiRing = aoi ? (aoi.type === 'circle'
      ? circlePolygon(aoi.center![0], aoi.center![1], Math.max(aoi.radius_km ?? 0, 0.3))
      : [...aoi.coordinates!, aoi.coordinates![0]]) : null;
    if (aoi && aoiRing && aoiRing.some((q) => visL(q[0], q[1]))) {
      const ring = aoiRing;
      L.push(new PolygonLayer({
        id: 'aoi',
        data: [{ polygon: ring }],
        getPolygon: (d: { polygon: number[][] }) => d.polygon as Pos[],
        getFillColor: [34, 211, 238, 28],
        getLineColor: [34, 211, 238, 255],
        getLineWidth: 2,
        lineWidthUnits: 'pixels',
        stroked: true,
        filled: true,
        parameters: SURFACE,
      }));
      if (aoi.type === 'circle') {
        L.push(new ScatterplotLayer({
          id: 'aoi-pin',
          data: [aoi.center!],
          getPosition: (d: [number, number]) => d,
          getRadius: 5,
          radiusUnits: 'pixels',
          getFillColor: [34, 211, 238, 255],
          getLineColor: [8, 12, 20, 255],
          lineWidthMinPixels: 2,
          stroked: true,
          parameters: SURFACE,
        }));
      }
    }
    // ---- draft
    const d = draftRef.current;
    if (drawMode === 'polygon' && (d.pts.length || d.cursor)) {
      const path = [...d.pts, ...(d.cursor ? [d.cursor] : [])];
      L.push(new PathLayer({
        id: 'draft-path',
        parameters: SURFACE,
        data: [{ path: d.pts.length >= 2 ? [...path, d.pts[0]] : path }],
        getPath: (x: { path: number[][] }) => x.path as Pos[],
        getColor: [250, 204, 21, 255],
        getWidth: 2,
        widthUnits: 'pixels',
        getDashArray: [4, 3],
      }));
      L.push(new ScatterplotLayer({
        id: 'draft-pts',
        parameters: SURFACE,
        data: d.pts,
        getPosition: (x: [number, number]) => x,
        getRadius: 4,
        radiusUnits: 'pixels',
        getFillColor: [250, 204, 21, 255],
      }));
    }
    if (drawMode === 'rectangle' && d.rectStart && d.cursor) {
      const [x0, y0] = d.rectStart;
      const [x1, y1] = d.cursor;
      L.push(new PolygonLayer({
        id: 'draft-rect',
        parameters: SURFACE,
        data: [{ polygon: [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]] }],
        getPolygon: (x: { polygon: number[][] }) => x.polygon as Pos[],
        getFillColor: [250, 204, 21, 40],
        getLineColor: [250, 204, 21, 255],
        getLineWidth: 2,
        lineWidthUnits: 'pixels',
      }));
    }

    // ---- line of sight for the active / hovered pass
    if (pass && aoi) {
      const c = useStore.getState().passesRes?.aoi.centroid ?? aoi.center ?? [0, 0];
      L.push(new LineLayer({
        id: 'los',
        data: [{ from: [c[0], c[1], 0], to: [pass.sub_lon, pass.sub_lat, zOf(pass.altitude_km)] }],
        getSourcePosition: (x: { from: number[] }) => x.from as Pos,
        getTargetPosition: (x: { to: number[] }) => x.to as Pos,
        getColor: [255, 255, 255, 220],
        getWidth: 1.5,
        widthUnits: 'pixels',
      }));
      L.push(new ScatterplotLayer({
        id: 'los-sat',
        data: [[pass.sub_lon, pass.sub_lat, zOf(pass.altitude_km)]],
        getPosition: (x: number[]) => x as Pos,
        getRadius: 7,
        radiusUnits: 'pixels',
        getFillColor: [255, 255, 255, 255],
        getLineColor: TYPE_COLOR[pass.sensor.type] ?? [255, 255, 255],
        lineWidthMinPixels: 3,
        stroked: true,
      }));
    }

    // ---- whole catalogue (OSIRIS-style neon dots, camera-facing)
    if (cloud && cloud.length) {
      const data = {
        length: cloud.length,
        attributes: {
          getPosition: { value: cloud.pos, size: 3 },
          getFillColor: { value: cloud.col, size: 4 },
        },
      };
      L.push(new ScatterplotLayer({
        id: 'space',
        data,
        radiusUnits: 'pixels',
        getRadius: 1.25,
        billboard: true,
        stroked: false,
        antialiasing: true,
        pickable: true,
        autoHighlight: true,
        highlightColor: [255, 255, 255, 255],
        parameters: { cullMode: 'none', depthWriteEnabled: false },
        onClick: (info: PickingInfo, ev: { srcEvent?: Event }) => {
          if (performance.now() - lastDrawClick < 400 || useStore.getState().drawMode) return;
          if (info.index < 0) return;
          const sat = satellites[cloud.idx[info.index]];
          const se = ev?.srcEvent as MouseEvent | undefined;
          const multi = !!(se?.shiftKey || se?.metaKey || se?.ctrlKey);
          if (sat) useStore.getState().toggleSelected(sat.norad, !multi);
        },
      }));
    }

    // ---- selected satellites (server positions) with a target reticle
    if (positions) {
      const pts: { norad: number; p: number[]; color: [number, number, number]; sel: boolean; name: string; type: string; alt: number }[] = [];
      for (let i = 0; i < positions.ns; i++) {
        const norad = positions.norads[i];
        const sel = selColor.has(norad);
        if (!sel && !visibleNorads.has(norad)) continue;
        const sat = satMap.get(norad);
        if (!sat) continue;
        const p = positionAt(positions, i, playhead);
        if (!p) continue;
        const type = primaryType(sat, filters.types);
        pts.push({ norad, p: [p[0], p[1], zOf(p[2])], color: sel ? selColor.get(norad)! : TYPE_COLOR[type] ?? [200, 200, 200], sel, name: sat.name, type, alt: p[2] });
      }
      // footprints of selected satellites at the playhead
      const foot: { polygon: number[][]; color: [number, number, number] }[] = [];
      for (const q of pts) {
        if (!q.sel) continue;
        const sat = satMap.get(q.norad)!;
        const cone = sat.sensors.filter((s) => s.type !== 'sar' && (s.for != null || s.swath));
        const R = 6371.0088;
        const r = R + q.alt;
        let reach = 0;
        for (const s of cone) {
          let eta = s.for != null ? (s.for * Math.PI) / 180 : Math.atan2(R * Math.sin(((s.swath ?? 0) / 2) / R), r - R * Math.cos(((s.swath ?? 0) / 2) / R));
          eta = Math.min(eta, Math.asin(R / r));
          const lam = Math.asin(Math.min(1, (r / R) * Math.sin(eta))) - eta;
          reach = Math.max(reach, lam * R);
        }
        if (reach > 0 && visL(q.p[0], q.p[1])) foot.push({ polygon: circlePolygon(q.p[0], q.p[1], reach, 96), color: q.color });
      }
      if (foot.length) {
        L.push(new PolygonLayer({
          id: 'footprints',
          data: foot,
          // a filled disc this size dips under the globe surface: outline only there
          filled: view !== 'globe',
          getPolygon: (x: { polygon: number[][] }) => x.polygon as Pos[],
          getFillColor: (x: { color: [number, number, number] }) => [x.color[0], x.color[1], x.color[2], 35],
          getLineColor: (x: { color: [number, number, number] }) => [x.color[0], x.color[1], x.color[2], 230],
          getLineWidth: 1.5,
          lineWidthUnits: 'pixels',
          parameters: SURFACE,
        }));
      }
      // soft glow + target reticle (ring) + bright core, OSIRIS style
      const tint = (c: [number, number, number], w: number): [number, number, number, number] =>
        [c[0] + (255 - c[0]) * w, c[1] + (255 - c[1]) * w, c[2] + (255 - c[2]) * w, 255];
      L.push(new ScatterplotLayer({
        id: 'sel-glow',
        billboard: true,
        data: pts,
        getPosition: (x: { p: number[] }) => x.p as Pos,
        getRadius: 11,
        radiusUnits: 'pixels',
        getFillColor: (x: { color: [number, number, number] }) => [x.color[0], x.color[1], x.color[2], 60],
        stroked: false,
        parameters: { cullMode: 'none', depthWriteEnabled: false, depthCompare: 'always' },
        updateTriggers: { getPosition: [playhead, altScale, is3d] },
      }));
      L.push(new ScatterplotLayer({
        id: 'sel-ring',
        billboard: true,
        data: pts,
        getPosition: (x: { p: number[] }) => x.p as Pos,
        getRadius: 8.5,
        radiusUnits: 'pixels',
        filled: false,
        stroked: true,
        getLineColor: (x: { color: [number, number, number] }) => [x.color[0], x.color[1], x.color[2], 255],
        getLineWidth: 2,
        lineWidthUnits: 'pixels',
        parameters: { cullMode: 'none', depthWriteEnabled: false, depthCompare: 'always' },
        updateTriggers: { getPosition: [playhead, altScale, is3d] },
      }));
      L.push(new ScatterplotLayer({
        id: 'sats',
        billboard: true,
        data: pts,
        getPosition: (x: { p: number[] }) => x.p as Pos,
        getRadius: 3.2,
        radiusUnits: 'pixels',
        getFillColor: (x: { color: [number, number, number] }) => tint(x.color, 0.55),
        stroked: false,
        pickable: true,
        autoHighlight: true,
        highlightColor: [255, 255, 255, 255],
        parameters: { cullMode: 'none', depthWriteEnabled: false, depthCompare: 'always' },
        updateTriggers: { getPosition: [playhead, altScale, is3d] },
        onClick: (info: PickingInfo, ev: { srcEvent?: Event }) => {
          if (performance.now() - lastDrawClick < 400 || useStore.getState().drawMode) return;
          const o = info.object as { norad: number } | undefined;
          const se = ev?.srcEvent as MouseEvent | undefined;
          const multi = !!(se?.shiftKey || se?.metaKey || se?.ctrlKey);
          if (o) useStore.getState().toggleSelected(o.norad, !multi);
        },
      }));
      if (showLabels) {
        const labeled = pts.filter((x) => x.sel || (pass && x.norad === pass.norad));
        if (labeled.length) {
          L.push(new TextLayer({
            id: 'labels',
            data: labeled,
            getPosition: (x: { p: number[] }) => x.p as Pos,
            getText: (x: { name: string }) => x.name,
            getSize: 12,
            getColor: [235, 240, 250, 255],
            getPixelOffset: [13, -12],
            getTextAnchor: 'start',
            fontFamily: 'Inter, system-ui, sans-serif',
            fontWeight: 600,
            outlineWidth: 3,
            outlineColor: [6, 10, 20, 230],
            fontSettings: { sdf: true },
            characterSet: 'auto',
            // MapLibre's globe leaves face culling on, which drops text quads; also draw over the
            // globe's depth buffer (the reticle itself stays depth-tested)
            parameters: { cullMode: 'none', depthCompare: 'always', depthWriteEnabled: false },
          }));
        }
      }
    }
    return L;
  }, [fresh, freshAges, selected, tracks, activeTrack, satMap, aoi, drawMode, draftVer, pass, positions, playhead, visibleNorads, filters, altScale, is3d, showLabels, nightCanvas, view, set, cloud, satellites, trackGeom, view === 'globe' ? camKey : 0]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    overlayRef.current?.setProps({
      layers,
      getTooltip: (info: PickingInfo) => {
        if (info.layer?.id.startsWith('freshness') && info.object != null && freshAges) {
          const ci = info.object as number;
          const age = freshAges.ages[ci];
          const st = useStore.getState();
          const label = st.fresh.mode === 'last' ? 'Last capture opportunity' : 'Next capture opportunity';
          const txt = Number.isFinite(age)
            ? `${label}: ${st.fresh.mode === 'last' ? `≈ ${fmtDuration(age)} before` : `in ≈ ${fmtDuration(age)} after`} playhead`
            : `No opportunity within ${FRESH_HORIZON_H} h`;
          return { html: `<div class="tt"><b>${txt}</b><div class="muted">${st.fresh.data?.cells[ci]} · H3 r${st.fresh.data?.cellRes?.[ci] ?? st.fresh.data?.res} · click for satellites</div></div>`, style: { background: 'none', padding: '0' } };
        }
        if (info.layer?.id === 'space' && info.index >= 0 && cloud) {
          const i = cloud.idx[info.index];
          const sat = satellites[i];
          if (!sat) return null;
          const alt = cloud.alt(info.index);
          const cat = cats[i];
          const c = SPACE_COLOR[cat];
          const who = [sat.operator ?? sat.owner_name ?? sat.owner, sat.country].filter(Boolean).join(' · ');
          return {
            html: `<div class="tt"><b><i class="tt-dot" style="background:rgb(${c[0]},${c[1]},${c[2]})"></i>${esc(sat.name)}</b><div class="muted">NORAD ${sat.norad} · ${SPACE_LABEL[cat]}${Number.isFinite(alt) ? ` · ${alt.toFixed(0)} km` : ''} · ${esc(sat.regime)}</div>${who ? `<div class="muted">${esc(who)}</div>` : ''}<div class="muted">click to select · shift-click to add</div></div>`,
            style: { background: 'none', padding: '0' },
          };
        }
        if (info.layer?.id === 'sats' && info.object) {
          const o = info.object as { name: string; norad: number; type: string; alt: number };
          return { html: `<div class="tt"><b>${o.name}</b><div class="muted">NORAD ${o.norad} · ${TYPE_LABEL[o.type] ?? o.type} · ${o.alt.toFixed(0)} km</div><div class="muted">${fmtUtc(useStore.getState().playhead)} UTC · click to select</div></div>`, style: { background: 'none', padding: '0' } };
        }
        return null;
      },
    });
  }, [layers, freshAges, cloud, satellites, cats]);

  return (
    <div className="map-wrap">
      <div ref={containerRef} className={`map ${view === 'globe' ? 'globe' : ''}`} />
    </div>
  );
}
