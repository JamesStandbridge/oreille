/**
 * Stretch curve (ADR 0005): deviation from equal temperament, in cents, of the *first partial*
 * (the pitch heard, what a tuning fork is compared with), with la 3 (A4) at 0.
 * Octaves are tuned by matching partials, so that the octave sounds beatless:
 *   - central octave la 2–la 3: la 2 on the 4:2 pair, the notes between interpolated;
 *   - upward: 4:2 up to do 5 (C6), then 2:1;
 *   - downward: 4:2 down to do 1 (C2), then 6:3;
 *   - each change of pair is blended over an octave, so the curve has no step.
 * Bounded by a plausible upright envelope; otherwise an average Railsback-type curve.
 */
import { A4_KEY, assertKey, KEY_MAX, KEY_MIN } from '../piano/notes.ts';

export type StretchSource = 'measured' | 'average';

export type StretchCurve = {
  readonly source: StretchSource;
  /** offsetsCents[key], index 0 unused. */
  readonly offsetsCents: readonly number[];
};

const A3_KEY = 37;
const C6_KEY = 64;
const C2_KEY = 16;

/** Upper keys around which the matched pair changes, and the half-width of the blend. */
const BASS_SWITCH = C2_KEY + 12;
const TREBLE_SWITCH = C6_KEY;
const BLEND_HALF_WIDTH = 6;

export type PairWeight = { readonly m: number; readonly weight: number };

/**
 * Which partial pairs set the octave below `upperKey` (partial m of the upper note against
 * partial 2m of the lower one): 6:3 in the low bass, 4:2 in the middle, 2:1 high up, with a
 * linear blend over an octave at each change so that the curve has no step.
 */
export function octavePairs(upperKey: number): PairWeight[] {
  const blend = (center: number, below: number, above: number): PairWeight[] => {
    const t = (upperKey - (center - BLEND_HALF_WIDTH)) / (2 * BLEND_HALF_WIDTH);
    return [
      { m: below, weight: 1 - t },
      { m: above, weight: t },
    ];
  };
  if (upperKey <= BASS_SWITCH - BLEND_HALF_WIDTH) return [{ m: 3, weight: 1 }];
  if (upperKey < BASS_SWITCH + BLEND_HALF_WIDTH) return blend(BASS_SWITCH, 3, 2);
  if (upperKey <= TREBLE_SWITCH - BLEND_HALF_WIDTH) return [{ m: 2, weight: 1 }];
  if (upperKey < TREBLE_SWITCH + BLEND_HALF_WIDTH) return blend(TREBLE_SWITCH, 2, 1);
  return [{ m: 1, weight: 1 }];
}

/** Octave width between first partials: the f0 width corrected by each string's own √(1+B). */
function blendedWidth(bLower: number, bUpper: number, upperKey: number): number {
  const f0Width = octavePairs(upperKey).reduce((sum, { m, weight }) => sum + weight * octaveWidthCents(bLower, bUpper, m), 0);
  return f0Width + 600 * Math.log2((1 + bUpper) / (1 + bLower));
}

/** Width in cents of a beatless octave whose upper note's partial m meets the lower note's 2m. */
export function octaveWidthCents(bLower: number, bUpper: number, m: number): number {
  return 1200 + 600 * Math.log2((1 + 4 * m * m * bLower) / (1 + m * m * bUpper));
}

/** Average upright stretch (Railsback type), anchored on the la of each octave. */
const AVERAGE_ANCHORS: readonly (readonly [number, number])[] = [
  [1, -30],
  [13, -14],
  [25, -6],
  [37, -2],
  [49, 0],
  [61, 3],
  [73, 9],
  [85, 22],
  [88, 26],
];

/** Linear interpolation between anchors spanning keys 1 to 88. */
function interpolate(anchors: readonly (readonly [number, number])[], key: number): number {
  const upper = Math.max(1, anchors.findIndex(([k]) => k >= key));
  const [k1, v1] = anchors[upper - 1] as readonly [number, number];
  const [k2, v2] = anchors[upper] as readonly [number, number];
  return v1 + ((v2 - v1) * (key - k1)) / (k2 - k1);
}

export function averageStretchCents(key: number): number {
  assertKey(key);
  return interpolate(AVERAGE_ANCHORS, key);
}

/** Plausible upright envelope: from −35 c at la −1 to +40 c at do 7, a little slack near la 3. */
export function stretchEnvelope(key: number): { readonly min: number; readonly max: number } {
  assertKey(key);
  if (key <= A4_KEY) return { min: (-35 * (A4_KEY - key)) / (A4_KEY - 1) - 2, max: 2 };
  return { min: -2, max: (40 * (key - A4_KEY)) / (KEY_MAX - A4_KEY) + 2 };
}

export function averageStretch(): StretchCurve {
  const offsets = [0];
  for (let key = KEY_MIN; key <= KEY_MAX; key++) offsets.push(averageStretchCents(key));
  return { source: 'average', offsetsCents: offsets };
}

/**
 * Computes the stretch from the inharmonicity of every key. Returns the average curve when
 * the result leaves the envelope (a bad B fit gives absurd octaves).
 */
export function computeStretch(bOf: (key: number) => number): StretchCurve {
  const offsets = new Array<number>(KEY_MAX + 1).fill(0);
  const equal = (key: number) => (key - A4_KEY) * 100;

  // la 2 from la 3 on the 4:2 pair, then the central octave interpolated.
  const a3 = equal(A4_KEY) - blendedWidth(bOf(A3_KEY), bOf(A4_KEY), A4_KEY);
  offsets[A3_KEY] = a3 - equal(A3_KEY);
  for (let key = A3_KEY + 1; key < A4_KEY; key++) {
    offsets[key] = ((offsets[A3_KEY] as number) * (A4_KEY - key)) / (A4_KEY - A3_KEY);
  }
  for (let key = A4_KEY + 1; key <= KEY_MAX; key++) {
    const width = blendedWidth(bOf(key - 12), bOf(key), key);
    offsets[key] = (offsets[key - 12] as number) + width - 1200;
  }
  for (let key = A3_KEY - 1; key >= KEY_MIN; key--) {
    const width = blendedWidth(bOf(key), bOf(key + 12), key + 12);
    offsets[key] = (offsets[key + 12] as number) - (width - 1200);
  }

  for (let key = KEY_MIN; key <= KEY_MAX; key++) {
    const { min, max } = stretchEnvelope(key);
    const value = offsets[key] as number;
    if (value < min || value > max) return averageStretch();
  }
  return { source: 'measured', offsetsCents: offsets };
}

/** Target of the first partial of a key: equal temperament on today's la 3, plus the stretch. */
export function targetFirstPartialHz(curve: StretchCurve, key: number, a4Hz: number): number {
  assertKey(key);
  return a4Hz * 2 ** ((key - A4_KEY) / 12) * 2 ** ((curve.offsetsCents[key] as number) / 1200);
}

/** Theoretical fundamental f0 of a string whose first partial is `firstPartialHz`. */
export function f0FromFirstPartial(firstPartialHz: number, b: number): number {
  return firstPartialHz / Math.sqrt(1 + b);
}
