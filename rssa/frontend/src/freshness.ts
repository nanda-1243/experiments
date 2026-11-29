import type { FreshnessData } from './api';

export interface FreshAges {
  /** seconds since last (mode=last) or until next (mode=next) opportunity; Infinity = none */
  ages: Float32Array;
  /** bucket index per cell; thresholds.length = beyond last threshold / none */
  buckets: Uint8Array;
  counts: number[];
  playBin: number;
}

function highestBit(x: number): number {
  return 31 - Math.clz32(x);
}
function lowestBit(x: number): number {
  return 31 - Math.clz32(x & -x);
}

/**
 * Age of the most recent (or time to the next) capture opportunity for every cell
 * relative to time ``t``. Search is limited to ``horizonH`` hours.
 */
export function computeAges(d: FreshnessData, t: number, mode: 'last' | 'next', thresholds: number[], horizonH: number): FreshAges {
  const n = d.ncells;
  const ages = new Float32Array(n);
  const buckets = new Uint8Array(n);
  const counts = new Array(thresholds.length + 1).fill(0);
  const pb = Math.floor((t - d.w0) / d.binSec);
  const horizonBins = Math.ceil((horizonH * 3600) / d.binSec);
  const nbytes = d.nbytes;
  const bits = d.bits;
  const thrSec = thresholds.map((h) => h * 3600);
  for (let c = 0; c < n; c++) {
    const base = c * nbytes;
    let found = -1;
    if (mode === 'last') {
      const hiBin = Math.min(pb, d.nbins - 1);
      const loBin = Math.max(0, pb - horizonBins);
      if (hiBin >= 0) {
        let k = hiBin >> 3;
        let v = bits[base + k] & ((2 << (hiBin & 7)) - 1);
        const kLo = loBin >> 3;
        while (true) {
          if (v) {
            const b = (k << 3) + highestBit(v);
            if (b >= loBin) found = b;
            break;
          }
          k--;
          if (k < kLo) break;
          v = bits[base + k];
        }
      }
    } else {
      const loBin = Math.max(0, pb);
      const hiBin = Math.min(d.nbins - 1, pb + horizonBins);
      if (loBin <= hiBin) {
        let k = loBin >> 3;
        let v = bits[base + k] & ~((1 << (loBin & 7)) - 1) & 0xff;
        const kHi = hiBin >> 3;
        while (true) {
          if (v) {
            const b = (k << 3) + lowestBit(v);
            if (b <= hiBin) found = b;
            break;
          }
          k++;
          if (k > kHi) break;
          v = bits[base + k];
        }
      }
    }
    let age = Infinity;
    if (found >= 0) {
      const mid = d.w0 + (found + 0.5) * d.binSec;
      age = found === pb ? 0 : Math.max(0, mode === 'last' ? t - mid : mid - t);
    }
    ages[c] = age;
    let bk = thrSec.length;
    for (let i = 0; i < thrSec.length; i++) {
      if (age <= thrSec[i]) {
        bk = i;
        break;
      }
    }
    buckets[c] = bk;
    counts[bk]++;
  }
  return { ages, buckets, counts, playBin: pb };
}

/** Count of opportunity bins for a cell within [t - h, t] (or [t, t + h]). */
export function countBins(d: FreshnessData, cell: number, t: number, mode: 'last' | 'next', horizonH: number): number {
  const pb = Math.floor((t - d.w0) / d.binSec);
  const hb = Math.ceil((horizonH * 3600) / d.binSec);
  const lo = mode === 'last' ? Math.max(0, pb - hb) : Math.max(0, pb);
  const hi = mode === 'last' ? Math.min(d.nbins - 1, pb) : Math.min(d.nbins - 1, pb + hb);
  let n = 0;
  for (let b = lo; b <= hi; b++) if (d.bits[cell * d.nbytes + (b >> 3)] & (1 << (b & 7))) n++;
  return n;
}

let memo: { d: FreshnessData; bin: number; mode: string; thr: string; out: FreshAges } | null = null;
/** Memoised computeAges keyed by data, playhead bin, mode and thresholds. */
export function getFreshAges(d: FreshnessData, t: number, mode: 'last' | 'next', thresholds: number[]): FreshAges {
  const bin = Math.floor((t - d.w0) / d.binSec);
  const thr = thresholds.join(',');
  if (memo && memo.d === d && memo.bin === bin && memo.mode === mode && memo.thr === thr) return memo.out;
  const out = computeAges(d, t, mode, thresholds, Math.max(...thresholds));
  memo = { d, bin, mode, thr, out };
  return out;
}

let autoMemo: { d: FreshnessData; bin: number; mode: string; out: number[] } | null = null;
/** Bucket thresholds for the "auto" scale: minutes if the median age is under 30 min. */
export function autoThresholds(d: FreshnessData, t: number, mode: 'last' | 'next', presets: Record<string, number[]>): number[] {
  const bin = Math.floor((t - d.w0) / d.binSec);
  if (autoMemo && autoMemo.d === d && autoMemo.bin === bin && autoMemo.mode === mode) return autoMemo.out;
  const probe = getFreshAges(d, t, mode, presets.hours);
  const finite: number[] = [];
  for (let i = 0; i < probe.ages.length; i += Math.max(1, Math.floor(probe.ages.length / 4000))) {
    if (Number.isFinite(probe.ages[i])) finite.push(probe.ages[i]);
  }
  finite.sort((a, b) => a - b);
  const median = finite.length ? finite[Math.floor(finite.length / 2)] : Infinity;
  const out = median < 1800 ? presets.minutes : presets.hours;
  autoMemo = { d, bin, mode, out };
  return out;
}
