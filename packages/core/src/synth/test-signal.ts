/**
 * The built-in test signal (ADR 0012): la 3 (A4) at 440 Hz − 12 c, inharmonic, one strike
 * every 3 s. Optionally a second string 3 c higher (≈ 0.76 beat/s) for unisons, struck
 * every 6 s so that enough beat periods fit in one strike. Produced frame
 * by frame so it enters the server exactly where microphone frames do.
 */
import { synthesizeStrike, type SynthString } from './string-synth.ts';

export const TEST_SIGNAL = {
  key: 49,
  offsetCents: -12,
  /** First partial (the pitch heard) at 440 Hz − 12 c ≈ 436.97 Hz. */
  firstPartialHz: 440 * 2 ** (-12 / 1200),
  f0Hz: (440 * 2 ** (-12 / 1200)) / Math.sqrt(1 + 4e-4),
  b: 4e-4,
  periodS: 3,
  beatPeriodS: 6,
  snrDb: 30,
  maxPartials: 12,
  secondStringCents: 3,
  /** Silence before the first strike, so the strike detector has a history to compare with. */
  leadInS: 0.5,
} as const;

export type TestSignalOptions = {
  readonly sampleRate: number;
  readonly secondString?: boolean;
  readonly seed?: number;
};

export type TestSignal = {
  /** The next `length` samples of the endless signal. */
  next(length: number): Float32Array;
};

export function createTestSignal(options: TestSignalOptions): TestSignal {
  const periodS = options.secondString ? TEST_SIGNAL.beatPeriodS : TEST_SIGNAL.periodS;
  const period = Math.round(periodS * options.sampleRate);
  const strings: SynthString[] = [{ f0Hz: TEST_SIGNAL.f0Hz, b: TEST_SIGNAL.b }];
  if (options.secondString) {
    strings.push({ f0Hz: TEST_SIGNAL.f0Hz * 2 ** (TEST_SIGNAL.secondStringCents / 1200), b: TEST_SIGNAL.b, gain: 0.8 });
  }
  let position = -Math.round(TEST_SIGNAL.leadInS * options.sampleRate);
  let strikeIndex = -1;
  let strike: Float32Array = new Float32Array(0);

  return {
    next(length) {
      const out = new Float32Array(length);
      for (let i = 0; i < length; i++, position++) {
        if (position < 0) continue;
        const index = Math.floor(position / period);
        if (index !== strikeIndex) {
          strikeIndex = index;
          strike = synthesizeStrike({
            strings,
            sampleRate: options.sampleRate,
            durationS: periodS,
            seed: (options.seed ?? 1) + index,
            snrDb: TEST_SIGNAL.snrDb,
            maxPartials: TEST_SIGNAL.maxPartials,
            sustain: options.secondString ? 4 : 1,
          });
        }
        out[i] = strike[position - index * period] as number;
      }
      return out;
    },
  };
}
