/**
 * Streaming measurement chain (ADR 0002, 0004): frames in, events out. Pure and
 * deterministic: time is derived from the number of samples pushed.
 */
import { analysisWindowS } from '../piano/registers.ts';
import { estimateBeats, type BeatEstimate } from './beats.ts';
import { OnsetDetector } from './onset.ts';
import { analysisConfidence, analyzeString, measuredPartialHz } from './string-analysis.ts';

export type MeasurementTarget = {
  /** Where the string should be: target f0, stretch included. */
  readonly expectedF0Hz: number;
  readonly bPrior: number;
  readonly referencePartial: number;
  /** Target frequency of the reference partial. */
  readonly targetReferenceHz: number;
  /** Partial whose beats are tracked (unisons), or null. */
  readonly beatPartial: number | null;
};

export type PipelineEvent =
  | { readonly type: 'level'; readonly atMs: number; readonly rmsDb: number; readonly peak: number; readonly clipped: boolean }
  | { readonly type: 'strike'; readonly atMs: number }
  | {
      readonly type: 'measurement';
      readonly atMs: number;
      readonly strikeAtMs: number;
      readonly windowIndex: number;
      readonly referenceHz: number;
      readonly offsetCents: number;
      readonly f0Hz: number;
      readonly b: number;
      readonly bFitted: boolean;
      readonly partialCount: number;
      readonly confidence: number;
    }
  | { readonly type: 'unstable'; readonly atMs: number; readonly strikeAtMs: number }
  | { readonly type: 'beats'; readonly atMs: number; readonly beatsPerSec: number; readonly strength: number };

export type PipelineOptions = {
  readonly sampleRate: number;
  readonly target: MeasurementTarget;
  /** Transient skipped after each strike, 60 to 100 ms (default 80). */
  readonly skipMs?: number;
};

export const MAX_STRIKE_S = 10;
const HISTORY_S = MAX_STRIKE_S + 1;
const DECAY_STOP_DB = 40;
const BEAT_START_S = 1.5;
const BEAT_EVERY_S = 0.5;
const CLIP_LEVEL = 0.999;
const FIRST_WINDOW_STABILITY = 0.8;
const STABILITY_CENTS = 0.5;

type Strike = {
  readonly start: number;
  nextAnalysisEnd: number;
  nextBeatsAt: number;
  windowIndex: number;
  peakRmsDb: number;
  readonly offsets: number[];
  lastPartialHz: number | null;
};

/** Ring buffer addressed by absolute sample index. */
class History {
  readonly #data: Float32Array;
  #written = 0;

  constructor(capacity: number) {
    this.#data = new Float32Array(capacity);
  }

  get written(): number {
    return this.#written;
  }

  write(samples: ArrayLike<number>): void {
    for (let i = 0; i < samples.length; i++) {
      this.#data[(this.#written + i) % this.#data.length] = samples[i] as number;
    }
    this.#written += samples.length;
  }

  /** Copies [start, start + length); the range must still be held. */
  read(start: number, length: number): Float32Array {
    const out = new Float32Array(length);
    for (let i = 0; i < length; i++) out[i] = this.#data[(start + i) % this.#data.length] as number;
    return out;
  }
}

function standardDeviation(values: readonly number[]): number {
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  return Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length);
}

export class MeasurementPipeline {
  readonly #sampleRate: number;
  readonly #skip: number;
  readonly #history: History;
  readonly #onsets: OnsetDetector;
  #target: MeasurementTarget;
  #strike: Strike | null = null;

  constructor(options: PipelineOptions) {
    this.#sampleRate = options.sampleRate;
    this.#skip = Math.round(((options.skipMs ?? 80) / 1000) * options.sampleRate);
    this.#history = new History(Math.round(HISTORY_S * options.sampleRate));
    this.#onsets = new OnsetDetector({ sampleRate: options.sampleRate });
    this.#target = options.target;
  }

  get target(): MeasurementTarget {
    return this.#target;
  }

  /** Changes the locked note. The strike in progress is dropped: its string is no longer the one wanted. */
  setTarget(target: MeasurementTarget): void {
    this.#target = target;
    this.#strike = null;
  }

  push(frame: ArrayLike<number>): PipelineEvent[] {
    const events: PipelineEvent[] = [];
    this.#history.write(frame);
    const now = this.#history.written;

    let energy = 0;
    let peak = 0;
    for (let i = 0; i < frame.length; i++) {
      const x = frame[i] as number;
      energy += x * x;
      peak = Math.max(peak, Math.abs(x));
    }
    const rmsDb = 10 * Math.log10(energy / Math.max(1, frame.length) + 1e-20);
    events.push({ type: 'level', atMs: this.#ms(now), rmsDb, peak, clipped: peak >= CLIP_LEVEL });

    for (const onset of this.#onsets.push(frame)) {
      events.push({ type: 'strike', atMs: this.#ms(onset) });
      this.#strike = {
        start: onset,
        nextAnalysisEnd: onset + this.#skip + this.#windowLength(),
        nextBeatsAt: onset + this.#skip + Math.round(BEAT_START_S * this.#sampleRate),
        windowIndex: 0,
        peakRmsDb: rmsDb,
        offsets: [],
        lastPartialHz: null,
      };
    }

    const strike = this.#strike;
    if (strike === null) return events;
    strike.peakRmsDb = Math.max(strike.peakRmsDb, rmsDb);
    const tooOld = now - strike.start > MAX_STRIKE_S * this.#sampleRate;
    const tooQuiet = rmsDb < strike.peakRmsDb - DECAY_STOP_DB;
    if (tooOld || tooQuiet) {
      this.#strike = null;
      return events;
    }

    while (strike.nextAnalysisEnd <= now) {
      events.push(this.#analyse(strike));
      strike.nextAnalysisEnd += Math.max(Math.round(0.05 * this.#sampleRate), Math.round(this.#windowLength() / 2));
    }
    if (this.#target.beatPartial !== null && strike.nextBeatsAt <= now) {
      const beats = this.#beats(strike, now);
      if (beats) events.push(beats);
      strike.nextBeatsAt += Math.round(BEAT_EVERY_S * this.#sampleRate);
    }
    return events;
  }

  #ms(sample: number): number {
    return Math.round((sample / this.#sampleRate) * 1000);
  }

  #windowLength(): number {
    return Math.round(analysisWindowS(this.#target.expectedF0Hz) * this.#sampleRate);
  }

  #analyse(strike: Strike): PipelineEvent {
    const length = this.#windowLength();
    const start = strike.nextAnalysisEnd - length;
    const target = this.#target;
    const analysis = analyzeString({
      samples: this.#history.read(start, length),
      sampleRate: this.#sampleRate,
      start: 0,
      length,
      expectedF0Hz: target.expectedF0Hz,
      bPrior: target.bPrior,
    });
    const atMs = this.#ms(strike.nextAnalysisEnd);
    const strikeAtMs = this.#ms(strike.start);
    if (analysis === null) return { type: 'unstable', atMs, strikeAtMs };

    const referenceHz = measuredPartialHz(analysis, target.referencePartial);
    const offsetCents = 1200 * Math.log2(referenceHz / target.targetReferenceHz);
    strike.offsets.push(offsetCents);
    if (target.beatPartial !== null) strike.lastPartialHz = measuredPartialHz(analysis, target.beatPartial);
    const recent = strike.offsets.slice(-3);
    const stability = recent.length < 2 ? FIRST_WINDOW_STABILITY : 1 / (1 + (standardDeviation(recent) / STABILITY_CENTS) ** 2);

    return {
      type: 'measurement',
      atMs,
      strikeAtMs,
      windowIndex: strike.windowIndex++,
      referenceHz,
      offsetCents,
      f0Hz: analysis.f0Hz,
      b: analysis.b,
      bFitted: analysis.bFitted,
      partialCount: analysis.partials.length,
      confidence: analysisConfidence(analysis) * stability,
    };
  }

  #beats(strike: Strike, now: number): PipelineEvent | null {
    if (strike.lastPartialHz === null) return null;
    const start = strike.start + this.#skip;
    // Never null here: beats are first estimated BEAT_START_S after the strike, long
    // enough for estimateBeats to accept the signal.
    const estimate = estimateBeats(this.#history.read(start, now - start), this.#sampleRate, 0, now - start, strike.lastPartialHz) as BeatEstimate;
    return { type: 'beats', atMs: this.#ms(now), ...estimate };
  }
}
