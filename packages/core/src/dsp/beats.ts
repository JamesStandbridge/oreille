/**
 * Unison beat rate (ADR 0004): complex demodulation of one partial in a narrow band,
 * log envelope, then a joint least-squares fit of a slow trend (the decay) and one
 * sinusoid (the beating). The beat rate is the frequency that best explains the envelope.
 */
import type { Samples } from './spectrum.ts';

export const BEAT_MIN_PER_SEC = 0.2;
export const BEAT_MAX_PER_SEC = 8;
/** Periods that must fit in the signal before a rate is reported. */
export const MIN_PERIODS = 2.5;

export type BeatEstimate = {
  readonly beatsPerSec: number;
  /** Share of the detrended envelope variance explained by the sinusoid, in [0, 1]. */
  readonly strength: number;
};

const ENVELOPE_RATE = 200;
const LOWPASS_HZ = 12;
const FIR_TAPS = 121;
const FLOOR_DB = -40;

/** Windowed-sinc low-pass taps (Blackman), unit DC gain. */
function lowPassTaps(cutoffHz: number, rate: number, taps: number): Float64Array {
  const h = new Float64Array(taps);
  const mid = (taps - 1) / 2;
  let sum = 0;
  for (let i = 0; i < taps; i++) {
    const t = i - mid;
    const sinc = t === 0 ? (2 * cutoffHz) / rate : Math.sin((2 * Math.PI * cutoffHz * t) / rate) / (Math.PI * t);
    const x = (2 * Math.PI * i) / (taps - 1);
    h[i] = sinc * (0.42 - 0.5 * Math.cos(x) + 0.08 * Math.cos(2 * x));
    sum += h[i] as number;
  }
  for (let i = 0; i < taps; i++) h[i] = (h[i] as number) / sum;
  return h;
}

/** Envelope of the partial in dB, sampled at ENVELOPE_RATE, relative to its maximum. */
export function partialEnvelopeDb(samples: Samples, sampleRate: number, start: number, length: number, partialHz: number): Float64Array {
  const block = Math.max(1, Math.round(sampleRate / ENVELOPE_RATE));
  const blocks = Math.floor(length / block);
  const re = new Float64Array(blocks);
  const im = new Float64Array(blocks);
  const w = (2 * Math.PI * partialHz) / sampleRate;
  // Demodulate, then average per block (a first, coarse low-pass that also decimates).
  for (let b = 0; b < blocks; b++) {
    let sr = 0;
    let si = 0;
    for (let i = 0; i < block; i++) {
      const n = start + b * block + i;
      const x = samples[n] as number;
      sr += x * Math.cos(w * n);
      si -= x * Math.sin(w * n);
    }
    re[b] = sr / block;
    im[b] = si / block;
  }
  const taps = lowPassTaps(LOWPASS_HZ, sampleRate / block, FIR_TAPS);
  const half = (FIR_TAPS - 1) / 2;
  const valid = blocks - 2 * half;
  const envelope = new Float64Array(Math.max(0, valid));
  let max = 0;
  for (let k = 0; k < valid; k++) {
    let fr = 0;
    let fi = 0;
    for (let j = 0; j < FIR_TAPS; j++) {
      fr += (taps[j] as number) * (re[k + j] as number);
      fi += (taps[j] as number) * (im[k + j] as number);
    }
    envelope[k] = Math.hypot(fr, fi);
    max = Math.max(max, envelope[k] as number);
  }
  for (let k = 0; k < valid; k++) {
    envelope[k] = max > 0 ? Math.max(FLOOR_DB, 20 * Math.log10((envelope[k] as number) / max)) : FLOOR_DB;
  }
  return envelope;
}

/**
 * Least-squares fit of a quadratic trend, plus a sinusoid at `freq` when given; returns the
 * residual sum of squares. Normal equations solved by Gaussian elimination.
 */
function residualForFrequency(y: Float64Array, t: Float64Array, freq: number | null): number {
  const n = y.length;
  const cols = freq === null ? 3 : 5;
  const ata = new Float64Array(cols * cols);
  const aty = new Float64Array(cols);
  const row = new Float64Array(cols);
  for (let i = 0; i < n; i++) {
    const ti = t[i] as number;
    row[0] = 1;
    row[1] = ti;
    row[2] = ti * ti;
    if (freq !== null) {
      row[3] = Math.cos(2 * Math.PI * freq * ti);
      row[4] = Math.sin(2 * Math.PI * freq * ti);
    }
    for (let a = 0; a < cols; a++) {
      aty[a] = (aty[a] as number) + (row[a] as number) * (y[i] as number);
      for (let b = 0; b < cols; b++) ata[a * cols + b] = (ata[a * cols + b] as number) + (row[a] as number) * (row[b] as number);
    }
  }
  // Gaussian elimination with partial pivoting.
  const m = Float64Array.from(ata);
  const v = Float64Array.from(aty);
  for (let c = 0; c < cols; c++) {
    let pivot = c;
    for (let r = c + 1; r < cols; r++) if (Math.abs(m[r * cols + c] as number) > Math.abs(m[pivot * cols + c] as number)) pivot = r;
    if (pivot !== c) {
      for (let k = 0; k < cols; k++) {
        const tmp = m[c * cols + k] as number;
        m[c * cols + k] = m[pivot * cols + k] as number;
        m[pivot * cols + k] = tmp;
      }
      const tv = v[c] as number;
      v[c] = v[pivot] as number;
      v[pivot] = tv;
    }
    const diag = m[c * cols + c] as number;
    for (let r = c + 1; r < cols; r++) {
      const f = (m[r * cols + c] as number) / diag;
      for (let k = c; k < cols; k++) m[r * cols + k] = (m[r * cols + k] as number) - f * (m[c * cols + k] as number);
      v[r] = (v[r] as number) - f * (v[c] as number);
    }
  }
  const coef = new Float64Array(cols);
  for (let c = cols - 1; c >= 0; c--) {
    let s = v[c] as number;
    for (let k = c + 1; k < cols; k++) s -= (m[c * cols + k] as number) * (coef[k] as number);
    coef[c] = s / (m[c * cols + c] as number);
  }
  let rss = 0;
  for (let i = 0; i < n; i++) {
    const ti = t[i] as number;
    let fit = (coef[0] as number) + (coef[1] as number) * ti + (coef[2] as number) * ti * ti;
    if (freq !== null) {
      fit += (coef[3] as number) * Math.cos(2 * Math.PI * freq * ti) + (coef[4] as number) * Math.sin(2 * Math.PI * freq * ti);
    }
    rss += ((y[i] as number) - fit) ** 2;
  }
  return rss;
}

/**
 * Beat rate of a partial, or null when the signal is too short for the slowest rate it
 * could hold, or when no modulation stands out.
 */
export function estimateBeats(samples: Samples, sampleRate: number, start: number, length: number, partialHz: number): BeatEstimate | null {
  const y = partialEnvelopeDb(samples, sampleRate, start, length, partialHz);
  const durationS = y.length / ENVELOPE_RATE;
  if (y.length < 16) return null;
  const minRate = Math.max(BEAT_MIN_PER_SEC, MIN_PERIODS / durationS);
  if (minRate >= BEAT_MAX_PER_SEC) return null;

  const t = new Float64Array(y.length);
  for (let i = 0; i < y.length; i++) t[i] = i / ENVELOPE_RATE - durationS / 2;

  // Coarse log-spaced grid, then golden-section refinement around the best point.
  const steps = 240;
  const ratio = (BEAT_MAX_PER_SEC / minRate) ** (1 / steps);
  let bestIndex = 0;
  let bestRss = Infinity;
  for (let i = 0; i <= steps; i++) {
    const rss = residualForFrequency(y, t, minRate * ratio ** i);
    if (rss < bestRss) {
      bestRss = rss;
      bestIndex = i;
    }
  }
  let lo = minRate * ratio ** Math.max(0, bestIndex - 1);
  let hi = minRate * ratio ** Math.min(steps, bestIndex + 1);
  const golden = (Math.sqrt(5) - 1) / 2;
  let x1 = hi - golden * (hi - lo);
  let x2 = lo + golden * (hi - lo);
  let f1 = residualForFrequency(y, t, x1);
  let f2 = residualForFrequency(y, t, x2);
  for (let i = 0; i < 40; i++) {
    if (f1 < f2) {
      hi = x2;
      x2 = x1;
      f2 = f1;
      x1 = hi - golden * (hi - lo);
      f1 = residualForFrequency(y, t, x1);
    } else {
      lo = x1;
      x1 = x2;
      f1 = f2;
      x2 = lo + golden * (hi - lo);
      f2 = residualForFrequency(y, t, x2);
    }
  }
  const beatsPerSec = (lo + hi) / 2;
  const best = residualForFrequency(y, t, beatsPerSec);
  const trend = residualForFrequency(y, t, null);
  // A flat envelope (silence) has nothing to explain.
  const strength = trend > 1e-9 ? Math.max(0, Math.min(1, 1 - best / trend)) : 0;
  return { beatsPerSec, strength };
}
