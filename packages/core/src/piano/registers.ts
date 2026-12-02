/**
 * Register-dependent analysis parameters (ADR 0004) and a plausible default B model
 * used before step 3 has measured the piano.
 */
import { assertKey, equalTemperedHz } from './notes.ts';

/** Analysis window length, longer in the bass where partials are close together. */
export function analysisWindowS(nominalF0Hz: number): number {
  if (nominalF0Hz < 55) return 1.0;
  if (nominalF0Hz < 110) return 0.6;
  if (nominalF0Hz < 440) return 0.35;
  if (nominalF0Hz < 1760) return 0.2;
  return 0.12;
}

/**
 * Partial on which the offset is read. The MacBook microphone barely hears below 100 Hz,
 * so the bass is read on an upper partial.
 */
export function referencePartial(key: number): number {
  const f0 = equalTemperedHz(key);
  if (f0 < 55) return 6;
  if (f0 < 110) return 4;
  if (f0 < 220) return 2;
  return 1;
}

/**
 * Typical upright inharmonicity: log10 B falls from the lowest wound strings to a minimum
 * near the wound/plain break, then rises steadily to the top.
 */
export function defaultInharmonicity(key: number): number {
  assertKey(key);
  const BREAK_KEY = 26;
  const log10B =
    key <= BREAK_KEY
      ? -3.3 + ((-4.0 - -3.3) * (key - 1)) / (BREAK_KEY - 1)
      : -4.0 + ((-1.6 - -4.0) * (key - BREAK_KEY)) / (88 - BREAK_KEY);
  return 10 ** log10B;
}

/** Frequency of partial n of a stiff string: n·f0·√(1+B·n²). */
export function partialHz(f0Hz: number, b: number, n: number): number {
  return n * f0Hz * Math.sqrt(1 + b * n * n);
}
