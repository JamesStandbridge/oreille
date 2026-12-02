/**
 * Streaming strike detector: spectral flux on a compressed magnitude spectrum, with an
 * adaptive threshold (running median + k·MAD), a level gate and a refractory period.
 */
import { fft } from './fft.ts';

export const ONSET_FRAME = 1024;
export const ONSET_HOP = 512;

export type OnsetOptions = {
  readonly sampleRate: number;
  /** Frames quieter than this never trigger, in dBFS. */
  readonly gateDb?: number;
  readonly refractoryMs?: number;
  readonly sensitivity?: number;
};

const HISTORY = 48;
const COMPRESSION = 100;
const MIN_RISE_DB = 1;
/** A flux this many times the threshold is a hammer even without an energy rise (soft re-strike). */
const STRONG_FLUX_FACTOR = 4;

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] as number;
}

export class OnsetDetector {
  readonly #sampleRate: number;
  readonly #gateDb: number;
  readonly #refractory: number;
  readonly #k: number;
  readonly #window = new Float64Array(ONSET_FRAME);
  readonly #frame = new Float64Array(ONSET_FRAME);
  readonly #previous = new Float64Array(ONSET_FRAME / 2);
  readonly #history: number[] = [];
  #filled = 0;
  /** Absolute index of the next sample to be pushed. */
  #position = 0;
  #lastOnset = -Infinity;
  #primed = false;
  /** Frame levels in dB, most recent last, to require a real rise of energy. */
  readonly #levels: number[] = [];

  constructor(options: OnsetOptions) {
    this.#sampleRate = options.sampleRate;
    this.#gateDb = options.gateDb ?? -55;
    this.#refractory = Math.round(((options.refractoryMs ?? 250) / 1000) * options.sampleRate);
    this.#k = options.sensitivity ?? 6;
    for (let i = 0; i < ONSET_FRAME; i++) this.#window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / ONSET_FRAME);
  }

  get sampleRate(): number {
    return this.#sampleRate;
  }

  /** Feeds samples; returns the absolute sample index of every strike detected. */
  push(samples: ArrayLike<number>): number[] {
    const onsets: number[] = [];
    for (let i = 0; i < samples.length; i++) {
      this.#frame[this.#filled++] = samples[i] as number;
      this.#position++;
      if (this.#filled === ONSET_FRAME) {
        const onset = this.#analyseFrame();
        if (onset !== null) onsets.push(onset);
        this.#frame.copyWithin(0, ONSET_HOP);
        this.#filled = ONSET_FRAME - ONSET_HOP;
      }
    }
    return onsets;
  }

  /** Offset in the frame of the sharpest rise of short-term energy (blocks of 64 samples). */
  #locateJump(): number {
    const BLOCK = 64;
    let best = 0;
    let bestRatio = 0;
    let previous = Infinity;
    for (let start = 0; start < ONSET_FRAME; start += BLOCK) {
      let energy = 1e-12;
      for (let i = start; i < start + BLOCK; i++) energy += (this.#frame[i] as number) ** 2;
      const ratio = energy / previous;
      if (ratio > bestRatio) {
        bestRatio = ratio;
        best = start;
      }
      previous = energy;
    }
    return best;
  }

  #analyseFrame(): number | null {
    const re = new Float64Array(ONSET_FRAME);
    const im = new Float64Array(ONSET_FRAME);
    let energy = 0;
    for (let i = 0; i < ONSET_FRAME; i++) {
      const x = this.#frame[i] as number;
      energy += x * x;
      re[i] = x * (this.#window[i] as number);
    }
    fft(re, im);
    let flux = 0;
    for (let k = 0; k < ONSET_FRAME / 2; k++) {
      const mag = Math.log1p(COMPRESSION * Math.hypot(re[k] as number, im[k] as number));
      flux += Math.max(0, mag - (this.#previous[k] as number));
      this.#previous[k] = mag;
    }
    if (!this.#primed) {
      // The first frame has no predecessor: its flux is meaningless.
      this.#primed = true;
      return null;
    }

    const levelDb = 10 * Math.log10(energy / ONSET_FRAME + 1e-20);
    // A strike adds energy; a ringing string only loses it. Compare with two hops back.
    const rising = levelDb - (this.#levels[0] ?? -Infinity) >= MIN_RISE_DB;
    this.#levels.push(levelDb);
    if (this.#levels.length > 2) this.#levels.shift();
    const frameStart = this.#position - ONSET_FRAME;
    let onset: number | null = null;
    if (this.#history.length >= 4) {
      const med = median(this.#history);
      const mad = median(this.#history.map((v) => Math.abs(v - med)));
      const threshold = med + this.#k * Math.max(mad, 0.05 * med, 1e-3);
      const at = frameStart + this.#locateJump();
      if (flux > threshold && (rising || flux > STRONG_FLUX_FACTOR * threshold) && levelDb > this.#gateDb && at - this.#lastOnset >= this.#refractory) {
        this.#lastOnset = at;
        onset = at;
      }
    }
    this.#history.push(flux);
    if (this.#history.length > HISTORY) this.#history.shift();
    return onset;
  }
}
