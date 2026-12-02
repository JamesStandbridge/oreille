/**
 * Inharmonicity across the keyboard (ADR 0005): log10 B affine in the key number, in two
 * segments either side of the break between wound and plain strings.
 */
import { assertKey, KEY_MAX } from './notes.ts';
import { defaultInharmonicity } from './registers.ts';

export type BPoint = { readonly key: number; readonly b: number };

export type Segment = { readonly slope: number; readonly intercept: number };

export type BModel = {
  readonly source: 'measured' | 'default';
  /** Last key with wound strings: the bass segment ends here. */
  readonly lastWoundKey: number;
  readonly bass: Segment;
  readonly treble: Segment;
  /** Share of the variance of log10 B explained by the model, over the measured points. */
  readonly r2: number;
};

export const MIN_B_POINTS = 5;
export const MIN_B_R2 = 0.8;

/** Least squares of y = intercept + slope·x; with one point the slope comes from `fallbackSlope`. */
function fitSegment(points: readonly { x: number; y: number }[], fallbackSlope: number): Segment {
  const n = points.length;
  const mx = points.reduce((s, p) => s + p.x, 0) / n;
  const my = points.reduce((s, p) => s + p.y, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (const p of points) {
    sxx += (p.x - mx) ** 2;
    sxy += (p.x - mx) * (p.y - my);
  }
  const slope = sxx > 0 ? sxy / sxx : fallbackSlope;
  return { slope, intercept: my - slope * mx };
}

function segmentFromDefault(from: number, to: number): Segment {
  const y1 = Math.log10(defaultInharmonicity(from));
  const y2 = Math.log10(defaultInharmonicity(to));
  const slope = (y2 - y1) / (to - from);
  return { slope, intercept: y1 - slope * from };
}

/** The typical upright model, used until step 3 has measured the piano. */
export function defaultBModel(lastWoundKey: number): BModel {
  assertKey(lastWoundKey);
  return {
    source: 'default',
    lastWoundKey,
    bass: segmentFromDefault(1, 26),
    treble: segmentFromDefault(26, KEY_MAX),
    r2: 1,
  };
}

export function inharmonicityAt(model: BModel, key: number): number {
  assertKey(key);
  const segment = key <= model.lastWoundKey ? model.bass : model.treble;
  return 10 ** (segment.intercept + segment.slope * key);
}

/**
 * Fits the two segments to the strings measured alone in step 3. Falls back to the default
 * model when there are too few points, a segment has none, or the fit explains too little.
 */
export function fitBModel(points: readonly BPoint[], lastWoundKey: number): BModel {
  const fallback = defaultBModel(lastWoundKey);
  const valid = points.filter((p) => p.b > 0 && Number.isFinite(p.b));
  const bass = valid.filter((p) => p.key <= lastWoundKey).map((p) => ({ x: p.key, y: Math.log10(p.b) }));
  const treble = valid.filter((p) => p.key > lastWoundKey).map((p) => ({ x: p.key, y: Math.log10(p.b) }));
  if (valid.length < MIN_B_POINTS || bass.length === 0 || treble.length === 0) return fallback;

  const model: BModel = {
    source: 'measured',
    lastWoundKey,
    bass: fitSegment(bass, fallback.bass.slope),
    treble: fitSegment(treble, fallback.treble.slope),
    r2: 0,
  };
  const ys = [...bass, ...treble];
  const mean = ys.reduce((s, p) => s + p.y, 0) / ys.length;
  let total = 0;
  let residual = 0;
  for (const p of ys) {
    total += (p.y - mean) ** 2;
    residual += (p.y - Math.log10(inharmonicityAt(model, p.x))) ** 2;
  }
  const r2 = total > 0 ? 1 - residual / total : 1;
  return r2 >= MIN_B_R2 ? { ...model, r2 } : { ...fallback, r2 };
}

/**
 * Strings to measure alone in step 3: the la of each octave the microphone hears well, the
 * last wound string and the first plain one (6 to 8 strings).
 */
export function inharmonicityProbeKeys(keyCount: 85 | 88, lastWoundKey: number): number[] {
  assertKey(lastWoundKey);
  const keys = new Set([13, 25, 37, 49, 61, 73, lastWoundKey]);
  if (lastWoundKey + 1 <= keyCount) keys.add(lastWoundKey + 1);
  return [...keys].sort((a, b) => a - b);
}
