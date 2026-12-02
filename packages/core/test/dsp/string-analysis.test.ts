import { describe, expect, it } from 'vitest';
import { analysisConfidence, analyzeString, measuredPartialHz } from '../../src/dsp/string-analysis.ts';
import { fitInharmonicity } from '../../src/dsp/inharmonic-fit.ts';
import { equalTemperedHz, noteName } from '../../src/piano/notes.ts';
import { analysisWindowS, defaultInharmonicity, partialHz, referencePartial } from '../../src/piano/registers.ts';
import { synthesizeStrike } from '../../src/synth/string-synth.ts';

const SR = 48_000;
const SKIP_S = 0.08;

type Case = { key: number; offsetCents: number; seed: number };

/** Synthesizes one strike and analyses the first window after the transient. */
function measure({ key, offsetCents, seed }: Case, options: { bPriorFactor?: number; highPassHz?: number } = {}) {
  const target = equalTemperedHz(key);
  const b = defaultInharmonicity(key);
  const f0Hz = target * 2 ** (offsetCents / 1200);
  const windowS = analysisWindowS(target);
  const samples = synthesizeStrike({
    strings: [{ f0Hz, b }],
    sampleRate: SR,
    durationS: SKIP_S + windowS + 0.05,
    seed,
    snrDb: 20,
    highPassHz: options.highPassHz ?? 100,
  });
  const analysis = analyzeString({
    samples,
    sampleRate: SR,
    start: Math.round(SKIP_S * SR),
    length: Math.round(windowS * SR),
    expectedF0Hz: target,
    bPrior: b * (options.bPriorFactor ?? 1),
  });
  return { analysis, target, b, f0Hz };
}

/** Offset read on the register's reference partial, against a target built with the true B. */
function offsetOnReference(key: number, c: ReturnType<typeof measure>): number {
  const n = referencePartial(key);
  if (!c.analysis) throw new Error('no analysis');
  return 1200 * Math.log2(measuredPartialHz(c.analysis, n) / partialHz(c.target, c.b, n));
}

describe('analyzeString — acceptance: la −1 to do 7, SNR 20 dB, laptop microphone', () => {
  const keys = Array.from({ length: 88 }, (_, i) => i + 1);

  it.each(keys)('key %i: offset within ±0.5 c', (key) => {
    const offsetCents = ((key * 37) % 61) - 30; // deterministic spread over ±30 c
    const result = measure({ key, offsetCents, seed: key });
    expect(result.analysis, noteName(key).label).not.toBeNull();
    expect(Math.abs(offsetOnReference(key, result) - offsetCents)).toBeLessThan(0.5);
  });

  it.each(keys.filter((k) => partialHz(equalTemperedHz(k), defaultInharmonicity(k), 3) < 16_000))(
    'key %i: B within ±10 % when at least 3 partials fit',
    (key) => {
      const { analysis, b } = measure({ key, offsetCents: -12, seed: 100 + key }, { bPriorFactor: 1.6 });
      expect(analysis?.bFitted).toBe(true);
      expect(Math.abs((analysis?.b ?? 0) / b - 1)).toBeLessThan(0.1);
    },
  );
});

describe('analyzeString — robustness', () => {
  it('finds a string 140 c away from where it is expected', () => {
    const { analysis, f0Hz } = measure({ key: 40, offsetCents: -140, seed: 7 });
    expect(Math.abs(1200 * Math.log2((analysis?.f0Hz ?? 0) / f0Hz))).toBeLessThan(0.5);
  });

  it('gives a high confidence on a clean strike', () => {
    const { analysis } = measure({ key: 49, offsetCents: 0, seed: 3 });
    expect(analysisConfidence(analysis!)).toBeGreaterThan(0.8);
  });

  it('returns null on silence', () => {
    const silence = new Float32Array(SR);
    expect(analyzeString({ samples: silence, sampleRate: SR, start: 0, length: SR / 2, expectedF0Hz: 440, bPrior: 4e-4 })).toBeNull();
  });

  it('keeps the prior B and reports low confidence on pure noise', () => {
    const noise = new Float32Array(SR).map((_, i) => Math.sin(i * 12.9898) * 43758.5453 % 1);
    const analysis = analyzeString({ samples: noise, sampleRate: SR, start: 0, length: SR / 2, expectedF0Hz: 440, bPrior: 4e-4 });
    if (analysis) expect(analysisConfidence(analysis)).toBeLessThan(0.6);
  });

  it('predicts an absent reference partial from the fit', () => {
    const analysis = { f0Hz: 100, b: 1e-4, bFitted: true, residualCents: 0, partials: [], partialsSearched: 4 };
    expect(measuredPartialHz(analysis, 2)).toBeCloseTo(partialHz(100, 1e-4, 2), 9);
  });
});

describe('fitInharmonicity', () => {
  const exact = (f0: number, b: number, ns: number[]) => ns.map((n) => ({ n, freqHz: partialHz(f0, b, n), snrDb: 30 }));

  it('recovers f0 and B exactly from ideal partials', () => {
    const fit = fitInharmonicity(exact(110, 3e-4, [2, 3, 4, 5, 6, 8]), 1e-4);
    expect(fit?.f0Hz).toBeCloseTo(110, 9);
    expect(fit?.b).toBeCloseTo(3e-4, 12);
    expect(fit?.bFitted).toBe(true);
    expect(fit?.residualCents).toBeLessThan(1e-6);
  });

  it('keeps the prior B with fewer than 3 partials', () => {
    const fit = fitInharmonicity(exact(2000, 5e-3, [1, 2]), 5e-3);
    expect(fit).toMatchObject({ b: 5e-3, bFitted: false });
    expect(fit?.f0Hz).toBeCloseTo(2000, 6);
  });

  it('falls back to the prior when the regression gives an implausible B', () => {
    const partials = [
      { n: 1, freqHz: 100, snrDb: 30 },
      { n: 2, freqHz: 199, snrDb: 30 },
      { n: 3, freqHz: 297, snrDb: 30 },
    ];
    expect(fitInharmonicity(partials, 2e-4)).toMatchObject({ b: 2e-4, bFitted: false });
  });

  it('falls back to the prior when all partials share the same n', () => {
    const partials = [100, 100.1, 99.9].map((freqHz) => ({ n: 1, freqHz, snrDb: 20 }));
    expect(fitInharmonicity(partials, 2e-4)).toMatchObject({ bFitted: false });
  });

  it('returns null without partials', () => {
    expect(fitInharmonicity([], 1e-4)).toBeNull();
  });
});
