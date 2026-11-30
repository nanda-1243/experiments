// "Space tracking" layer: the whole catalogue as category-coloured dots.
//
// Positions come from SGP4 in a Web Worker (satellite.js) using the latest
// element set of each satellite, so the cloud animates without any per-frame
// network traffic. Selected satellites are drawn from the server's ephemeris
// instead (historical element sets, same as the pass search).
import { useEffect, useRef, useState } from 'react';
import type { Satellite } from './api';
import type { WorkerIn, WorkerOut } from './space.worker';
import { useStore } from './store';

export type SpaceCat = 'eo' | 'military' | 'comms' | 'nav' | 'station' | 'other';

export const SPACE_CATS: { id: SpaceCat; label: string; hint: string; color: [number, number, number] }[] = [
  { id: 'eo', label: 'Earth observation', hint: 'Catalogued imaging satellites. The search filters (sensor type, GSD, owner …) apply.', color: [255, 196, 61] },
  { id: 'military', label: 'Military / intel', hint: 'Reconnaissance, ELINT, military comms and attributed defence payloads (open-source attribution).', color: [255, 86, 86] },
  { id: 'comms', label: 'Starlink / comms', hint: 'Broadband constellations, GEO comsats, IoT.', color: [0, 230, 118] },
  { id: 'nav', label: 'GPS / navigation', hint: 'GPS, Galileo, BeiDou, GLONASS, QZSS, NavIC.', color: [77, 141, 255] },
  { id: 'station', label: 'Stations / science', hint: 'Crewed stations, visiting vehicles, telescopes, geodesy.', color: [222, 132, 255] },
  { id: 'other', label: 'Unidentified', hint: 'Active payloads with no catalogue or class match.', color: [0, 214, 240] },
];
export const SPACE_COLOR: Record<SpaceCat, [number, number, number]> = Object.fromEntries(
  SPACE_CATS.map((c) => [c.id, c.color]),
) as Record<SpaceCat, [number, number, number]>;
export const SPACE_LABEL: Record<SpaceCat, string> = Object.fromEntries(
  SPACE_CATS.map((c) => [c.id, c.label]),
) as Record<SpaceCat, string>;

const MIL_OPERATOR = /(\bNRO\b|\bDoD\b|\bPLA\b|Space Force|\bMoD\b|Armed Forces|Ministry of Defen[cs]e|\(defen[cs]e\))/;
const MIL_NAME = new RegExp(
  '^(USA \\d|NROL|YAOGAN|COSMOS|KOSMOS|OFEQ|OFEK|SHIYAN|TJS|MUOS|WGS|AEHF|MILSTAR|SKYNET|SYRACUSE|SICRAL|' +
    'SDA[ -]|PRAETORIAN|MERIDIAN|BLAGOVEST|RADUGA|LUCH|GSSAP|SBIRS|DSP|NOSS|CSO[- ]|HELIOS|SAR-LUPE|SARAH|' +
    'IGS[- ]|PERSONA|BARS-M|LOTOS|PION|TSELINA|STRELA|RODNIK|GONETS|XJS|JILIN-1 SP)',
);

/** OSIRIS-style mission category of a catalogue object. */
export function spaceCategory(s: Satellite): SpaceCat {
  if (s.class === 'navigation') return 'nav';
  if (MIL_NAME.test(s.name) || (s.operator != null && MIL_OPERATOR.test(s.operator)) || s.sensors.some((x) => x.type === 'recon')) return 'military';
  if (s.class === 'imaging') return 'eo';
  if (s.class === 'communications') return 'comms';
  if (s.class === 'station' || s.class === 'science') return 'station';
  return 'other';
}

/** Category of every satellite, in satellite order. */
export function categorize(sats: Satellite[]): SpaceCat[] {
  return sats.map(spaceCategory);
}

// ------------------------------------------------------------------ worker
export interface SpaceSnapshot {
  version: number;
  /** time of `a`; `b` is at t + dt */
  t: number;
  dt: number;
  a: Float32Array;
  b: Float32Array;
}

const DT = 60;
let worker: Worker | null = null;
function getWorker(): Worker {
  if (!worker) worker = new Worker(new URL('./space.worker.ts', import.meta.url), { type: 'module' });
  return worker;
}

/**
 * Positions of the whole catalogue around the playhead. Returns a pair of
 * snapshots (t, t + 60 s) that `cloudAt` interpolates; a new pair is requested
 * whenever the playhead leaves the window.
 */
export function useSpaceSnapshot(enabled: boolean): SpaceSnapshot | null {
  const satellites = useStore((s) => s.satellites);
  const playhead = useStore((s) => s.playhead);
  const [snap, setSnap] = useState<SpaceSnapshot | null>(null);
  const st = useRef({ version: 0, ready: -1, inflight: false, want: NaN, id: 0 });

  // (re)initialise the worker when the catalogue changes
  useEffect(() => {
    if (!enabled || !satellites.length) return;
    const w = getWorker();
    const s = st.current;
    s.version += 1;
    const version = s.version;
    const onMsg = (e: MessageEvent<WorkerOut>) => {
      const m = e.data;
      if (m.version !== s.version) return;
      if (m.type === 'ready') {
        s.ready = m.version;
        s.inflight = false;
        request(w);
      } else if (m.type === 'pos') {
        s.inflight = false;
        setSnap({ version: m.version, t: m.t, dt: m.dt, a: m.a, b: m.b });
        // the playhead may have moved on while we were busy
        const p = useStore.getState().playhead;
        if (p < m.t - DT / 2 || p > m.t + DT * 1.5) request(w);
      }
    };
    w.addEventListener('message', onMsg);
    w.postMessage({
      type: 'init',
      version,
      els: satellites.map((x) => ({
        norad: x.norad, name: x.name, epoch: x.epoch, mean_motion: x.mean_motion, eccentricity: x.eccentricity,
        inclination: x.inclination, raan: x.raan, arg_perigee: x.arg_perigee, mean_anomaly: x.mean_anomaly,
        bstar: x.bstar, rev_at_epoch: x.rev_at_epoch,
      })),
    } satisfies WorkerIn);
    return () => w.removeEventListener('message', onMsg);
  }, [satellites, enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  function request(w: Worker) {
    const s = st.current;
    if (s.ready !== s.version || s.inflight) return;
    const p = useStore.getState().playhead;
    // start a little before the playhead so forward playback stays inside the pair
    const t = Math.floor(p) - 5;
    s.inflight = true;
    s.id += 1;
    w.postMessage({ type: 'prop', id: s.id, version: s.version, t, dt: DT } satisfies WorkerIn);
  }

  useEffect(() => {
    if (!enabled || !worker) return;
    const s = st.current;
    if (snap && snap.version === s.version && playhead >= snap.t - DT / 2 && playhead <= snap.t + DT * 1.5) return;
    request(worker);
  }, [playhead, enabled, snap]); // eslint-disable-line react-hooks/exhaustive-deps

  return enabled && snap && snap.version === st.current.version ? snap : null;
}

/** Linear interpolation of satellite i in the snapshot at time t: [lon, lat, altKm] or null. */
export function snapAt(s: SpaceSnapshot, i: number, t: number, out: number[]): boolean {
  const o = i * 3;
  const lon0 = s.a[o];
  const lon1 = s.b[o];
  if (!Number.isFinite(lon0) || !Number.isFinite(lon1)) return false;
  const u = (t - s.t) / s.dt;
  let dl = lon1 - lon0;
  if (dl > 180) dl -= 360;
  if (dl < -180) dl += 360;
  let lon = lon0 + dl * u;
  if (lon > 180) lon -= 360;
  if (lon < -180) lon += 360;
  out[0] = lon;
  out[1] = s.a[o + 1] + (s.b[o + 1] - s.a[o + 1]) * u;
  out[2] = s.a[o + 2] + (s.b[o + 2] - s.a[o + 2]) * u;
  return true;
}
