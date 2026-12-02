/**
 * Windowed, zero-padded power spectrum in dB, and sub-bin peak picking by quadratic
 * interpolation on the log magnitude (ADR 0004).
 */
import { fft, nextPowerOfTwo } from './fft.ts';

export type Samples = ArrayLike<number>;

export type Spectrum = {
  /** Power in dB for bins 0..size/2. */
  readonly db: Float64Array;
  readonly binHz: number;
};

export type Peak = { readonly freqHz: number; readonly db: number };

const windows = new Map<number, Float64Array>();

/** Exact Blackman window, normalised to unit sum (so a sine of amplitude A peaks at A/2). */
export function blackman(length: number): Float64Array {
  const cached = windows.get(length);
  if (cached) return cached;
  const w = new Float64Array(length);
  let sum = 0;
  for (let i = 0; i < length; i++) {
    const x = (2 * Math.PI * i) / (length - 1);
    w[i] = 0.42 - 0.5 * Math.cos(x) + 0.08 * Math.cos(2 * x);
    sum += w[i] as number;
  }
  for (let i = 0; i < length; i++) w[i] = (w[i] as number) / sum;
  windows.set(length, w);
  return w;
}

const FLOOR_DB = -300;

export function powerSpectrum(samples: Samples, sampleRate: number, start: number, length: number, padFactor = 4): Spectrum {
  if (start < 0 || start + length > samples.length || length < 16) {
    throw new RangeError(`segment ${start}+${length} outside a buffer of ${samples.length}`);
  }
  const size = nextPowerOfTwo(length * padFactor);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const w = blackman(length);
  for (let i = 0; i < length; i++) re[i] = (samples[start + i] as number) * (w[i] as number);
  fft(re, im);
  const db = new Float64Array(size / 2 + 1);
  for (let k = 0; k <= size / 2; k++) {
    const power = (re[k] as number) ** 2 + (im[k] as number) ** 2;
    db[k] = power > 0 ? Math.max(FLOOR_DB, 10 * Math.log10(power)) : FLOOR_DB;
  }
  return { db, binHz: sampleRate / size };
}

/** Value at the nearest bin, or the floor outside the spectrum. */
export function dbAt(spectrum: Spectrum, freqHz: number): number {
  const k = Math.round(freqHz / spectrum.binHz);
  return k >= 0 && k < spectrum.db.length ? (spectrum.db[k] as number) : FLOOR_DB;
}

/**
 * Highest local maximum strictly inside [loHz, hiHz], refined by a parabola through the
 * three log-magnitude bins around it. Returns null when the maximum sits on the edge
 * of the range (the real peak is outside).
 */
export function findPeak(spectrum: Spectrum, loHz: number, hiHz: number): Peak | null {
  const { db, binHz } = spectrum;
  const lo = Math.max(1, Math.ceil(loHz / binHz));
  const hi = Math.min(db.length - 2, Math.floor(hiHz / binHz));
  if (hi - lo < 2) return null;
  let best = lo;
  for (let k = lo + 1; k <= hi; k++) if ((db[k] as number) > (db[best] as number)) best = k;
  if (best === lo || best === hi) return null;
  const a = db[best - 1] as number;
  const b = db[best] as number;
  const c = db[best + 1] as number;
  // b is the first strict maximum, so a < b and a − 2b + c < 0: the parabola opens downward.
  const delta = (0.5 * (a - c)) / (a - 2 * b + c);
  return { freqHz: (best + delta) * binHz, db: b - 0.25 * (a - c) * delta };
}

/** Median dB in [centerHz ± halfBandHz], ignoring bins within ± excludeHz of the center. */
export function localFloorDb(spectrum: Spectrum, centerHz: number, halfBandHz: number, excludeHz: number): number {
  const { db, binHz } = spectrum;
  const values: number[] = [];
  const lo = Math.max(0, Math.floor((centerHz - halfBandHz) / binHz));
  const hi = Math.min(db.length - 1, Math.ceil((centerHz + halfBandHz) / binHz));
  for (let k = lo; k <= hi; k++) {
    if (Math.abs(k * binHz - centerHz) > excludeHz) values.push(db[k] as number);
  }
  if (values.length === 0) return FLOOR_DB;
  values.sort((x, y) => x - y);
  return values[Math.floor(values.length / 2)] as number;
}
