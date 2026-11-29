import type { SensorType } from './api';

// ------------------------------------------------------------------ time
export const HOUR = 3600;
export const DAY = 86400;

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

export function fmtUtc(t: number, withSeconds = true): string {
  const d = new Date(t * 1000);
  const s = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  return withSeconds ? `${s}:${pad(d.getUTCSeconds())}` : s;
}

export function fmtTime(t: number): string {
  const d = new Date(t * 1000);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

export function fmtDuration(sec: number): string {
  const s = Math.abs(sec);
  if (s < 60) return `${Math.round(s)}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${pad(Math.round(s % 60))}s`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ${pad(Math.floor((s % 3600) / 60))}m`;
  return `${Math.floor(s / 86400)}d ${pad(Math.floor((s % 86400) / 3600))}h`;
}

export function fmtRelative(t: number, ref: number): string {
  const d = t - ref;
  return d >= 0 ? `in ${fmtDuration(d)}` : `${fmtDuration(d)} ago`;
}

/** Value for <input type="datetime-local"> interpreted as UTC. */
export function toInputUtc(t: number | null): string {
  if (t == null) return '';
  const d = new Date(t * 1000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export function fromInputUtc(v: string): number | null {
  if (!v) return null;
  const t = Date.parse(v + ':00Z');
  return Number.isFinite(t) ? t / 1000 : null;
}

export function fmtNum(v: number | null | undefined, digits = 1): string {
  if (v == null || !Number.isFinite(v)) return '—';
  return v.toFixed(digits);
}

export function fmtGsd(m: number | null | undefined): string {
  if (m == null || !Number.isFinite(m)) return '—';
  if (m < 10) return `${m.toFixed(2)} m`;
  if (m < 1000) return `${m.toFixed(0)} m`;
  return `${(m / 1000).toFixed(1)} km`;
}

export function fmtLst(h: number | null | undefined): string {
  if (h == null || !Number.isFinite(h)) return '—';
  const hh = Math.floor(h);
  const mm = Math.round((h - hh) * 60);
  return `${pad(hh % 24)}:${pad(mm % 60)}`;
}

export function compass(az: number): string {
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return dirs[Math.round(((az % 360) + 360) % 360 / 22.5) % 16];
}

// ---------------------------------------------------------------- colours
export const SENSOR_TYPES: { id: SensorType; label: string; color: [number, number, number]; defaultOn: boolean }[] = [
  { id: 'optical', label: 'Optical (VHR)', color: [56, 189, 248], defaultOn: true },
  { id: 'multispectral', label: 'Multispectral', color: [52, 211, 153], defaultOn: true },
  { id: 'hyperspectral', label: 'Hyperspectral', color: [167, 139, 250], defaultOn: true },
  { id: 'sar', label: 'SAR', color: [251, 146, 60], defaultOn: true },
  { id: 'thermal', label: 'Thermal IR', color: [248, 113, 113], defaultOn: true },
  { id: 'video', label: 'Video', color: [244, 114, 182], defaultOn: true },
  { id: 'recon', label: 'Recon (unattributed)', color: [250, 204, 21], defaultOn: false },
  { id: 'weather', label: 'Weather imager', color: [148, 163, 184], defaultOn: false },
  { id: 'atmospheric', label: 'Atmospheric', color: [125, 211, 252], defaultOn: false },
  { id: 'microwave', label: 'Microwave', color: [94, 234, 212], defaultOn: false },
  { id: 'altimeter', label: 'Altimeter', color: [203, 213, 225], defaultOn: false },
  { id: 'lidar', label: 'Lidar', color: [190, 242, 100], defaultOn: false },
  { id: 'rf', label: 'RF / AIS / ELINT', color: [232, 121, 249], defaultOn: false },
  { id: 'unknown', label: 'Unknown (estimated)', color: [161, 161, 170], defaultOn: false },
];
export const TYPE_COLOR: Record<string, [number, number, number]> = Object.fromEntries(
  SENSOR_TYPES.map((t) => [t.id, t.color]),
);
export const TYPE_LABEL: Record<string, string> = Object.fromEntries(SENSOR_TYPES.map((t) => [t.id, t.label]));
export const rgb = (c: [number, number, number], a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

export const CLASSES: { id: string; label: string; hint: string }[] = [
  { id: 'imaging', label: 'Earth observation (catalogued)', hint: 'Satellites matched to the sensor catalogue' },
  { id: 'unknown', label: 'Unidentified payloads', hint: 'No catalogue entry: default 30° field of regard, marked estimated' },
  { id: 'communications', label: 'Communications', hint: 'Starlink, OneWeb, GEO comsats … (estimated geometry only)' },
  { id: 'navigation', label: 'Navigation', hint: 'GPS, Galileo, BeiDou, GLONASS …' },
  { id: 'station', label: 'Crewed / stations', hint: 'ISS modules, CSS, visiting vehicles' },
  { id: 'science', label: 'Science / geodesy', hint: 'Telescopes, geodetic spheres' },
];

// Freshness buckets: upper bounds in hours, colours from fresh to stale.
export const DEFAULT_THRESHOLDS = [1, 3, 6, 12, 24, 72];
export const THRESHOLD_PRESETS: Record<string, number[]> = {
  minutes: [1 / 6, 1 / 3, 0.5, 1, 2, 6],
  hours: [1, 3, 6, 12, 24, 72],
};
/** Search horizon (hours) used for freshness requests. */
export const FRESH_HORIZON_H = 72;

export function fmtHours(h: number): string {
  if (h < 1) return `${Math.round(h * 60)}m`;
  if (h < 24 || h % 24 !== 0) return `${+h.toFixed(2)}h`;
  return `${h / 24}d`;
}
export const FRESH_COLORS: [number, number, number][] = [
  [34, 197, 94],
  [132, 204, 22],
  [234, 179, 8],
  [249, 115, 22],
  [220, 38, 38],
  [127, 29, 29],
];
export const STALE_COLOR: [number, number, number] = [71, 85, 105];

// ------------------------------------------------------------------- geo
export function circlePolygon(lon: number, lat: number, radiusKm: number, n = 72): [number, number][] {
  const R = 6371.0088;
  const d = radiusKm / R;
  const la1 = (lat * Math.PI) / 180;
  const lo1 = (lon * Math.PI) / 180;
  const out: [number, number][] = [];
  for (let k = 0; k <= n; k++) {
    const b = (2 * Math.PI * k) / n;
    const la2 = Math.asin(Math.sin(la1) * Math.cos(d) + Math.cos(la1) * Math.sin(d) * Math.cos(b));
    const lo2 = lo1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la1), Math.cos(d) - Math.sin(la1) * Math.sin(la2));
    out.push([(lo2 * 180) / Math.PI, (la2 * 180) / Math.PI]);
  }
  return out;
}

export function haversineKm(a: [number, number], b: [number, number]): number {
  const R = 6371.0088;
  const toR = Math.PI / 180;
  const dLat = (b[1] - a[1]) * toR;
  const dLon = (b[0] - a[0]) * toR;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * toR) * Math.cos(b[1] * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Split a lon/lat path where it jumps across the antimeridian. */
export function splitAntimeridian(lon: number[], lat: number[], alt?: number[], scale = 1): number[][][] {
  const parts: number[][][] = [];
  let cur: number[][] = [];
  for (let i = 0; i < lon.length; i++) {
    if (lon[i] == null || lat[i] == null) continue;
    const p = alt ? [lon[i], lat[i], alt[i] * scale] : [lon[i], lat[i]];
    if (cur.length && Math.abs(lon[i] - cur[cur.length - 1][0]) > 180) {
      parts.push(cur);
      cur = [];
    }
    cur.push(p);
  }
  if (cur.length) parts.push(cur);
  return parts;
}

/** Unwrap longitudes so consecutive samples never jump by more than 180 degrees. */
export function unwrapLon(lon: number[]): number[] {
  const out = lon.slice();
  for (let i = 1; i < out.length; i++) {
    let d = out[i] - out[i - 1];
    while (d > 180) { out[i] -= 360; d -= 360; }
    while (d < -180) { out[i] += 360; d += 360; }
  }
  return out;
}

export function downloadText(name: string, text: string, mime = 'text/plain') {
  const blob = new Blob([text], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    if (v == null) return '';
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
}
