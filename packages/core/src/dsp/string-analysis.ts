/**
 * One analysis window of a struck string whose note is known (« note verrouillée »):
 * locate the partials near n·f0·√(1+B·n²), fit f0 and B, read the reference partial.
 */
import { partialHz } from '../piano/registers.ts';
import { fitInharmonicity, type InharmonicFit, type MeasuredPartial } from './inharmonic-fit.ts';
import { dbAt, findPeak, localFloorDb, powerSpectrum, type Samples, type Spectrum } from './spectrum.ts';

export type StringAnalysisInput = {
  readonly samples: Samples;
  readonly sampleRate: number;
  /** First sample of the window and its length. */
  readonly start: number;
  readonly length: number;
  /** Where the string is expected (the target), and the prior inharmonicity. */
  readonly expectedF0Hz: number;
  readonly bPrior: number;
  /** How far from expectedF0Hz the string may be, default ±150 c. */
  readonly searchCents?: number;
  readonly maxPartials?: number;
};

export type StringAnalysis = InharmonicFit & {
  readonly partials: readonly MeasuredPartial[];
  /** Number of partials that were inside the usable band. */
  readonly partialsSearched: number;
};

export const MIN_PARTIAL_SNR_DB = 15;
/** Once the fit rests on 3 partials, a peak further than this from its prediction is noise. */
const MAX_DEVIATION_CENTS = 20;
const MAX_ANALYSIS_HZ = 16_000;
const SCORE_PARTIALS = 10;
const SCORE_RANGE_DB = 60;
const SEARCH_FRACTION_OF_F0 = 0.25;

function usableLimitHz(sampleRate: number): number {
  return Math.min(MAX_ANALYSIS_HZ, 0.45 * sampleRate);
}

/**
 * Coarse search: the cents offset that best aligns the whole partial series with the
 * spectrum. Aligning all partials at once avoids locking onto a neighbouring partial.
 */
function coarseOffsetCents(spectrum: Spectrum, f0Hz: number, b: number, searchCents: number, limitHz: number): number {
  let maxDb = -Infinity;
  for (const v of spectrum.db) maxDb = Math.max(maxDb, v);
  const floor = maxDb - SCORE_RANGE_DB;
  let bestCents = 0;
  let bestScore = -Infinity;
  for (let cents = -searchCents; cents <= searchCents; cents += 1) {
    const f = f0Hz * 2 ** (cents / 1200);
    let score = 0;
    for (let n = 1; n <= SCORE_PARTIALS; n++) {
      const fn = partialHz(f, b, n);
      if (fn >= limitHz) break;
      score += Math.max(0, dbAt(spectrum, fn) - floor);
    }
    if (score > bestScore) {
      bestScore = score;
      bestCents = cents;
    }
  }
  return bestCents;
}

export function analyzeString(input: StringAnalysisInput): StringAnalysis | null {
  const { samples, sampleRate, start, length, bPrior } = input;
  const spectrum = powerSpectrum(samples, sampleRate, start, length);
  const limitHz = usableLimitHz(sampleRate);
  const maxN = input.maxPartials ?? 16;
  // Main lobe of a Blackman window: ±3 bins of the unpadded transform.
  const mainLobeHz = (3 * sampleRate) / length;

  const offset = coarseOffsetCents(spectrum, input.expectedF0Hz, bPrior, input.searchCents ?? 150, limitHz);
  let f0Hz = input.expectedF0Hz * 2 ** (offset / 1200);
  let b = bPrior;

  const partials: MeasuredPartial[] = [];
  let searched = 0;
  for (let n = 1; n <= maxN; n++) {
    const predicted = partialHz(f0Hz, b, n);
    if (predicted >= limitHz) break;
    searched++;
    const halfWidth = Math.max(SEARCH_FRACTION_OF_F0 * f0Hz, 1.5 * mainLobeHz);
    const peak = findPeak(spectrum, predicted - halfWidth, predicted + halfWidth);
    if (peak === null) continue;
    const floor = localFloorDb(spectrum, peak.freqHz, Math.max(0.5 * f0Hz, 6 * mainLobeHz), 2 * mainLobeHz);
    const snrDb = peak.db - floor;
    if (snrDb < MIN_PARTIAL_SNR_DB) continue;
    if (partials.length >= 3 && Math.abs(1200 * Math.log2(peak.freqHz / predicted)) > MAX_DEVIATION_CENTS) continue;
    partials.push({ n, freqHz: peak.freqHz, snrDb });
    // Never null here: `partials` holds at least the peak just added.
    const fit = fitInharmonicity(partials, bPrior) as InharmonicFit;
    f0Hz = fit.f0Hz;
    b = fit.b;
  }

  const fit = fitInharmonicity(partials, bPrior);
  return fit ? { ...fit, partials, partialsSearched: searched } : null;
}

/**
 * Frequency of partial n as measured: the observed peak when present, otherwise the
 * value predicted by the fit.
 */
export function measuredPartialHz(analysis: StringAnalysis, n: number): number {
  const observed = analysis.partials.find((p) => p.n === n);
  return observed ? observed.freqHz : partialHz(analysis.f0Hz, analysis.b, n);
}

/** Single-window confidence in [0, 1]: enough partials, and a small fit residual. */
export function analysisConfidence(analysis: StringAnalysis): number {
  const wanted = Math.min(4, Math.max(1, analysis.partialsSearched));
  const partialScore = Math.min(1, analysis.partials.length / wanted);
  const residualScore = 1 / (1 + (analysis.residualCents / 1.5) ** 2);
  return partialScore * residualScore;
}
