/**
 * Estimate f0 and B from measured partials by SNR-weighted linear regression of
 * (fn/n)² = f0² + f0²·B·n² (ADR 0004).
 */
import { partialHz } from '../piano/registers.ts';

export type MeasuredPartial = {
  readonly n: number;
  readonly freqHz: number;
  readonly snrDb: number;
};

export type InharmonicFit = {
  readonly f0Hz: number;
  readonly b: number;
  /** True when B comes from the regression, false when the prior was kept. */
  readonly bFitted: boolean;
  /** RMS distance of the partials to the model, in cents. */
  readonly residualCents: number;
};

export const MIN_PARTIALS_FOR_B = 3;
const B_MIN = 1e-6;
const B_MAX = 0.2;
const MAX_WEIGHT_DB = 40;

function weight(snrDb: number): number {
  return 10 ** (Math.min(snrDb, MAX_WEIGHT_DB) / 10);
}

function residualCents(partials: readonly MeasuredPartial[], f0Hz: number, b: number): number {
  let sum = 0;
  for (const p of partials) sum += (1200 * Math.log2(p.freqHz / partialHz(f0Hz, b, p.n))) ** 2;
  return Math.sqrt(sum / partials.length);
}

/** Weighted mean of the f0 implied by each partial for a fixed B. */
function f0WithFixedB(partials: readonly MeasuredPartial[], b: number): number {
  let num = 0;
  let den = 0;
  for (const p of partials) {
    const w = weight(p.snrDb);
    num += (w * p.freqHz) / (p.n * Math.sqrt(1 + b * p.n * p.n));
    den += w;
  }
  return num / den;
}

export function fitInharmonicity(partials: readonly MeasuredPartial[], bPrior: number): InharmonicFit | null {
  if (partials.length === 0) return null;

  if (partials.length >= MIN_PARTIALS_FOR_B) {
    let sw = 0;
    let sx = 0;
    let sy = 0;
    let sxx = 0;
    let sxy = 0;
    for (const p of partials) {
      const w = weight(p.snrDb);
      const x = p.n * p.n;
      const y = (p.freqHz / p.n) ** 2;
      sw += w;
      sx += w * x;
      sy += w * y;
      sxx += w * x * x;
      sxy += w * x * y;
    }
    const det = sw * sxx - sx * sx;
    if (det > 0) {
      const slope = (sw * sxy - sx * sy) / det;
      const intercept = (sy - slope * sx) / sw;
      const b = slope / intercept;
      if (intercept > 0 && b >= B_MIN && b <= B_MAX) {
        const f0Hz = Math.sqrt(intercept);
        return { f0Hz, b, bFitted: true, residualCents: residualCents(partials, f0Hz, b) };
      }
    }
  }

  const f0Hz = f0WithFixedB(partials, bPrior);
  return { f0Hz, b: bPrior, bFitted: false, residualCents: residualCents(partials, f0Hz, bPrior) };
}
