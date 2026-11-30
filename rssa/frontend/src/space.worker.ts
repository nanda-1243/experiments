/// <reference lib="webworker" />
// SGP4 for the whole catalogue, off the main thread.
//
// init: mean elements for every satellite -> satrecs
// prop: positions at t and t + dt as Float32 [lon, lat, altKm] per satellite
//       (NaN where SGP4 fails), returned as transferable buffers.
import { eciToGeodetic, gstime, json2satrec, propagate, type SatRec } from 'satellite.js';

export interface WorkerElements {
  norad: number;
  name: string;
  epoch: string;
  mean_motion: number;
  eccentricity: number;
  inclination: number;
  raan: number;
  arg_perigee: number;
  mean_anomaly: number;
  bstar: number;
  rev_at_epoch: number | null;
}

export type WorkerIn =
  | { type: 'init'; version: number; els: WorkerElements[] }
  | { type: 'prop'; id: number; version: number; t: number; dt: number };

export type WorkerOut =
  | { type: 'ready'; version: number; n: number; failed: number }
  | { type: 'pos'; id: number; version: number; t: number; dt: number; a: Float32Array; b: Float32Array };

const scope = self as unknown as DedicatedWorkerGlobalScope;
let recs: (SatRec | null)[] = [];
let version = -1;
const R2D = 180 / Math.PI;

function positionsAt(t: number): Float32Array {
  const out = new Float32Array(recs.length * 3);
  const date = new Date(t * 1000);
  const g = gstime(date);
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    const o = i * 3;
    let ok = false;
    if (r) {
      try {
        const pv = propagate(r, date);
        if (pv && pv.position && typeof pv.position !== 'boolean') {
          const geo = eciToGeodetic(pv.position, g);
          out[o] = geo.longitude * R2D;
          out[o + 1] = geo.latitude * R2D;
          out[o + 2] = geo.height;
          ok = Number.isFinite(geo.height) && geo.height > 80;
        }
      } catch {
        ok = false;
      }
    }
    if (!ok) out[o] = out[o + 1] = out[o + 2] = NaN;
  }
  return out;
}

scope.onmessage = (e: MessageEvent<WorkerIn>) => {
  const m = e.data;
  if (m.type === 'init') {
    let failed = 0;
    recs = m.els.map((s) => {
      try {
        const r = json2satrec({
          OBJECT_NAME: s.name,
          OBJECT_ID: '',
          EPOCH: s.epoch.replace(/Z$/, ''),
          MEAN_MOTION: s.mean_motion,
          ECCENTRICITY: s.eccentricity,
          INCLINATION: s.inclination,
          RA_OF_ASC_NODE: s.raan,
          ARG_OF_PERICENTER: s.arg_perigee,
          MEAN_ANOMALY: s.mean_anomaly,
          EPHEMERIS_TYPE: 0,
          CLASSIFICATION_TYPE: 'U',
          NORAD_CAT_ID: s.norad,
          ELEMENT_SET_NO: 999,
          REV_AT_EPOCH: s.rev_at_epoch ?? 0,
          BSTAR: s.bstar,
          MEAN_MOTION_DOT: 0,
          MEAN_MOTION_DDOT: 0,
        });
        if (r.error) {
          failed++;
          return null;
        }
        return r;
      } catch {
        failed++;
        return null;
      }
    });
    version = m.version;
    scope.postMessage({ type: 'ready', version, n: recs.length, failed } satisfies WorkerOut);
    return;
  }
  if (m.type === 'prop') {
    if (m.version !== version) return;
    const a = positionsAt(m.t);
    const b = positionsAt(m.t + m.dt);
    scope.postMessage({ type: 'pos', id: m.id, version, t: m.t, dt: m.dt, a, b } satisfies WorkerOut, [a.buffer, b.buffer]);
  }
};
