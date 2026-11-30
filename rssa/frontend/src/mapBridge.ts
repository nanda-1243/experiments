// The live MapLibre map, for code outside MapView (guided tours, search) that
// needs to move the camera or convert between screen and map coordinates.
import type maplibregl from 'maplibre-gl';

export const mapBridge: { map: maplibregl.Map | null } = { map: null };

/** Screen (client) position of a lon/lat, or null when off the visible globe / map. */
export function screenOf(lon: number, lat: number): { x: number; y: number } | null {
  const map = mapBridge.map;
  if (!map) return null;
  const r = map.getContainer().getBoundingClientRect();
  const p = map.project([lon, lat]);
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  return { x: r.left + p.x, y: r.top + p.y };
}

/** Fly the camera and resolve when it stops (or after a timeout). */
export function flyTo(lon: number, lat: number, zoom: number, duration = 1800): Promise<void> {
  const map = mapBridge.map;
  if (!map) return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      map.off('moveend', finish);
      resolve();
    };
    map.once('moveend', finish);
    window.setTimeout(finish, duration + 1500);
    map.flyTo({ center: [lon, lat], zoom, duration, essential: true });
  });
}

/** Zoom at which the whole globe (plus the compressed GEO ring) fits the map. */
export function globeFitZoom(): number {
  const el = mapBridge.map?.getContainer();
  if (!el) return 1;
  return Math.min(1.7, Math.log2((0.3 * Math.min(el.clientWidth, el.clientHeight)) / 128));
}
