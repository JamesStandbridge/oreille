import { describe, expect, it } from 'vitest';
import { defaultBModel, fitBModel, inharmonicityAt, inharmonicityProbeKeys } from '../../src/piano/inharmonicity-model.ts';
import { equalTemperedHz } from '../../src/piano/notes.ts';
import { partialHz } from '../../src/piano/registers.ts';
import {
  averageStretch,
  averageStretchCents,
  computeStretch,
  octavePairs,
  octaveWidthCents,
  stretchEnvelope,
  f0FromFirstPartial,
  targetFirstPartialHz,
} from '../../src/tuning/stretch.ts';

const LAST_WOUND = 28;

describe('B model in two segments', () => {
  const truth = { bass: { slope: -0.03, intercept: -3.2 }, treble: { slope: 0.04, intercept: -5.3 } };
  const trueB = (key: number) => 10 ** (key <= LAST_WOUND ? truth.bass.intercept + truth.bass.slope * key : truth.treble.intercept + truth.treble.slope * key);

  it('recovers both segments from the probe strings', () => {
    const keys = inharmonicityProbeKeys(88, LAST_WOUND);
    expect(keys).toEqual([13, 25, 28, 29, 37, 49, 61, 73]);
    const model = fitBModel(
      keys.map((key, i) => ({ key, b: trueB(key) * (1 + (i % 2 === 0 ? 0.03 : -0.03)) })),
      LAST_WOUND,
    );
    expect(model.source).toBe('measured');
    expect(model.r2).toBeGreaterThan(0.95);
    for (const key of [1, 20, 28, 29, 50, 88]) expect(Math.abs(inharmonicityAt(model, key) / trueB(key) - 1)).toBeLessThan(0.1);
  });

  it('uses the default slope when a segment has a single point', () => {
    const model = fitBModel(
      [25, 37, 49, 61, 73].map((key) => ({ key, b: trueB(key) })),
      25,
    );
    expect(model.source).toBe('measured');
    expect(model.bass.slope).toBe(defaultBModel(25).bass.slope);
  });

  it('falls back to the default model with too few points, an empty segment, or a poor fit', () => {
    expect(fitBModel([{ key: 49, b: 4e-4 }], LAST_WOUND).source).toBe('default');
    expect(fitBModel([37, 49, 61, 73, 85].map((key) => ({ key, b: trueB(key) })), LAST_WOUND).source).toBe('default');
    const noisy = [13, 25, 29, 37, 49, 61, 73].map((key, i) => ({ key, b: i % 2 === 0 ? 1e-2 : 1e-5 }));
    const poor = fitBModel(noisy, LAST_WOUND);
    expect(poor.source).toBe('default');
    expect(poor.r2).toBeLessThan(0.8);
  });

  it('ignores invalid values and accepts a perfectly flat B', () => {
    const flat = [13, 25, 29, 37, 49, 61].map((key) => ({ key, b: 3e-4 }));
    const model = fitBModel([...flat, { key: 70, b: 0 }, { key: 71, b: Number.NaN }], LAST_WOUND);
    expect(model).toMatchObject({ source: 'measured', r2: 1 });
    expect(inharmonicityAt(model, 80)).toBeCloseTo(3e-4, 12);
  });

  it('omits the first plain string beyond the last key', () => {
    expect(inharmonicityProbeKeys(85, 85)).toEqual([13, 25, 37, 49, 61, 73, 85]);
  });
});

describe('octave widths', () => {
  it('is a pure 1200 c octave without inharmonicity', () => {
    expect(octaveWidthCents(0, 0, 2)).toBe(1200);
  });

  it('picks 6:3 in the low bass, 4:2 in the middle, 2:1 high up, blended in between', () => {
    expect(octavePairs(22)).toEqual([{ m: 3, weight: 1 }]);
    expect(octavePairs(28)).toEqual([
      { m: 3, weight: 0.5 },
      { m: 2, weight: 0.5 },
    ]);
    expect(octavePairs(34)).toEqual([{ m: 2, weight: 1 }]);
    expect(octavePairs(58)).toEqual([{ m: 2, weight: 1 }]);
    expect(octavePairs(61)).toEqual([
      { m: 2, weight: 0.75 },
      { m: 1, weight: 0.25 },
    ]);
    expect(octavePairs(70)).toEqual([{ m: 1, weight: 1 }]);
  });

  it('makes the matched partials coincide exactly outside the blends', () => {
    const model = defaultBModel(LAST_WOUND);
    const curve = computeStretch((k) => inharmonicityAt(model, k));
    for (const upper of [20, 40, 46, 76, 88]) {
      const lower = upper - 12;
      const m = (octavePairs(upper)[0] as { m: number }).m;
      const bu = inharmonicityAt(model, upper);
      const bl = inharmonicityAt(model, lower);
      const fu = partialHz(f0FromFirstPartial(targetFirstPartialHz(curve, upper, 440), bu), bu, m);
      const fl = partialHz(f0FromFirstPartial(targetFirstPartialHz(curve, lower, 440), bl), bl, 2 * m);
      expect(1200 * Math.log2(fu / fl)).toBeCloseTo(0, 6);
    }
  });
});

describe('computeStretch', () => {
  it('is flat for an ideal string', () => {
    const curve = computeStretch(() => 0);
    expect(curve.source).toBe('measured');
    for (let key = 1; key <= 88; key++) expect(curve.offsetsCents[key]).toBeCloseTo(0, 9);
  });

  it('gives a plausible upright curve for the default model, la 3 at zero', () => {
    const model = defaultBModel(LAST_WOUND);
    const curve = computeStretch((k) => inharmonicityAt(model, k));
    expect(curve.source).toBe('measured');
    expect(curve.offsetsCents[49]).toBe(0);
    expect(curve.offsetsCents[1]).toBeLessThan(-10);
    expect(curve.offsetsCents[88]).toBeGreaterThan(10);
    // Monotonic, but for the small step of the B model at the wound/plain break.
    for (let key = 2; key <= 88; key++) expect(curve.offsetsCents[key]).toBeGreaterThanOrEqual((curve.offsetsCents[key - 1] as number) - 0.5);
  });

  it('falls back to the average curve when B is absurd', () => {
    expect(computeStretch(() => 0.05).source).toBe('average');
    expect(computeStretch((k) => (k < 49 ? 0.05 : 0)).source).toBe('average');
  });

  it('targets the stretched first partial on today’s pitch, and derives f0 from it', () => {
    const curve = averageStretch();
    expect(targetFirstPartialHz(curve, 49, 436)).toBe(436);
    expect(targetFirstPartialHz(curve, 1, 440)).toBeCloseTo(equalTemperedHz(1) * 2 ** (-30 / 1200), 9);
    expect(partialHz(f0FromFirstPartial(440, 4e-4), 4e-4, 1)).toBeCloseTo(440, 9);
  });
});

describe('average curve and envelope', () => {
  it('interpolates between the anchors and stays in the envelope', () => {
    expect(averageStretchCents(1)).toBe(-30);
    expect(averageStretchCents(49)).toBe(0);
    expect(averageStretchCents(43)).toBe(-1);
    expect(averageStretchCents(88)).toBe(26);
    for (let key = 1; key <= 88; key++) {
      const { min, max } = stretchEnvelope(key);
      expect(averageStretchCents(key)).toBeGreaterThanOrEqual(min);
      expect(averageStretchCents(key)).toBeLessThanOrEqual(max);
    }
  });
});
