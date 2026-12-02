/**
 * Choice of today's pitch from the measured la 3 (ADR 0006). An old piano that is very flat
 * cannot take a full pitch raise in one day; one that is sharp comes back down to 440.
 */
export const A4_REFERENCE_HZ = 440;
export const MAX_RAISE_CENTS = 30;

export type DayPitchRule = 'standard' | 'halfway' | 'partialRaise' | 'lowerToStandard';

export type DayPitch = {
  /** Target of la 3 relative to 440 Hz, in cents. */
  readonly targetCents: number;
  readonly targetHz: number;
  readonly rule: DayPitchRule;
};

function centsToHz(cents: number): number {
  return A4_REFERENCE_HZ * 2 ** (cents / 1200);
}

export function chooseDayPitch(measuredCents: number): DayPitch {
  let targetCents: number;
  let rule: DayPitchRule;
  if (Math.abs(measuredCents) < 15) {
    targetCents = 0;
    rule = 'standard';
  } else if (measuredCents > 0) {
    targetCents = 0;
    rule = 'lowerToStandard';
  } else if (measuredCents >= -50) {
    targetCents = measuredCents / 2;
    rule = 'halfway';
  } else {
    targetCents = measuredCents + MAX_RAISE_CENTS;
    rule = 'partialRaise';
  }
  return { targetCents, targetHz: centsToHz(targetCents), rule };
}

/** Highest la 3 accepted as a target: no more than 30 c above where the piano is today. */
export function maxTargetHz(measuredCents: number): number {
  return centsToHz(Math.max(0, measuredCents + MAX_RAISE_CENTS));
}

/** Median of the strikes of la 3 (step 1 uses three). */
export function median(values: readonly number[]): number {
  if (values.length === 0) throw new RangeError('median of an empty list');
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}
