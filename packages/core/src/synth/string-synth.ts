/**
 * Synthetic piano strike: inharmonic partials with a two-stage decay, a short hammer
 * transient, optional extra strings (for beats), white noise at a given SNR and an
 * optional high-pass that mimics a laptop microphone.
 */
import { partialHz } from '../piano/registers.ts';
import { createRandom, type Random } from './random.ts';

export type SynthString = {
  readonly f0Hz: number;
  readonly b: number;
  /** Relative level, default 1. */
  readonly gain?: number;
};

export type StrikeOptions = {
  readonly strings: readonly SynthString[];
  readonly sampleRate: number;
  readonly durationS: number;
  readonly seed?: number;
  /** Signal-to-noise ratio over the whole buffer, in dB. Omit for no noise. */
  readonly snrDb?: number;
  readonly maxPartials?: number;
  /** Second-order high-pass corner (laptop microphone), in Hz. */
  readonly highPassHz?: number;
  /** Multiplies every decay time (long sustain for beat tests). */
  readonly sustain?: number;
  /** Peak amplitude of the result, default 0.5. */
  readonly peak?: number;
};

const NYQUIST_MARGIN = 0.45;
const MAX_PARTIAL_HZ = 20_000;

/** Prompt and aftersound decay times for a partial, in seconds. */
function decayTimesS(freqHz: number, sustain: number): [number, number] {
  const prompt = Math.min(2.5, 0.9 * (261.6 / freqHz) ** 0.55) * sustain;
  return [prompt, prompt * 6];
}

function partialAmplitude(n: number, f0Hz: number): number {
  // Bass strings are rich in upper partials, treble strings much less so.
  const rolloff = f0Hz < 200 ? 0.6 : f0Hz < 1000 ? 1.0 : 1.6;
  return 1 / n ** rolloff;
}

function renderString(out: Float64Array, s: SynthString, options: StrikeOptions, random: Random): void {
  const { sampleRate } = options;
  const maxN = options.maxPartials ?? 16;
  const limitHz = Math.min(MAX_PARTIAL_HZ, NYQUIST_MARGIN * sampleRate);
  const gain = s.gain ?? 1;
  for (let n = 1; n <= maxN; n++) {
    const f = partialHz(s.f0Hz, s.b, n);
    if (f >= limitHz) break;
    const amp = gain * partialAmplitude(n, s.f0Hz);
    const [tau1, tau2] = decayTimesS(f, options.sustain ?? 1);
    const k1 = Math.exp(-1 / (tau1 * sampleRate));
    const k2 = Math.exp(-1 / (tau2 * sampleRate));
    const w = (2 * Math.PI * f) / sampleRate;
    const phase = random.next() * 2 * Math.PI;
    // Recursive oscillator: cheaper and exact enough for long buffers.
    let e1 = 0.7 * amp;
    let e2 = 0.3 * amp;
    let c = Math.cos(phase);
    let si = Math.sin(phase);
    const cw = Math.cos(w);
    const sw = Math.sin(w);
    for (let i = 0; i < out.length; i++) {
      out[i] = (out[i] as number) + (e1 + e2) * si;
      const nc = c * cw - si * sw;
      si = si * cw + c * sw;
      c = nc;
      e1 *= k1;
      e2 *= k2;
    }
  }
}

function addHammer(out: Float64Array, sampleRate: number, random: Random): void {
  const length = Math.min(out.length, Math.round(0.03 * sampleRate));
  for (let i = 0; i < length; i++) {
    out[i] = (out[i] as number) + 0.3 * random.gaussian() * Math.exp(-i / (0.004 * sampleRate));
  }
}

function rms(buffer: Float64Array): number {
  let sum = 0;
  for (const x of buffer) sum += x * x;
  return Math.sqrt(sum / buffer.length);
}

/** In-place RBJ second-order Butterworth high-pass. */
export function highPass(buffer: Float64Array, sampleRate: number, cornerHz: number): void {
  const w0 = (2 * Math.PI * cornerHz) / sampleRate;
  const alpha = Math.sin(w0) / Math.SQRT2;
  const cos = Math.cos(w0);
  const a0 = 1 + alpha;
  const b0 = (1 + cos) / 2 / a0;
  const b1 = -(1 + cos) / a0;
  const a1 = (-2 * cos) / a0;
  const a2 = (1 - alpha) / a0;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < buffer.length; i++) {
    const x = buffer[i] as number;
    const y = b0 * x + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    buffer[i] = y;
  }
}

export function synthesizeStrike(options: StrikeOptions): Float32Array {
  const random = createRandom(options.seed ?? 1);
  const length = Math.round(options.durationS * options.sampleRate);
  const signal = new Float64Array(length);
  for (const s of options.strings) renderString(signal, s, options, random);
  addHammer(signal, options.sampleRate, random);
  if (options.highPassHz !== undefined) highPass(signal, options.sampleRate, options.highPassHz);

  if (options.snrDb !== undefined) {
    const noiseRms = rms(signal) / 10 ** (options.snrDb / 20);
    for (let i = 0; i < length; i++) signal[i] = (signal[i] as number) + noiseRms * random.gaussian();
  }

  let max = 0;
  for (const x of signal) max = Math.max(max, Math.abs(x));
  const scale = max > 0 ? (options.peak ?? 0.5) / max : 0;
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = (signal[i] as number) * scale;
  return out;
}
