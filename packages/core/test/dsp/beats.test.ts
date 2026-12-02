import { describe, expect, it } from 'vitest';
import { estimateBeats, partialEnvelopeDb } from '../../src/dsp/beats.ts';
import { equalTemperedHz } from '../../src/piano/notes.ts';
import { defaultInharmonicity, partialHz } from '../../src/piano/registers.ts';
import { synthesizeStrike } from '../../src/synth/string-synth.ts';

const SR = 48_000;
const SKIP_S = 0.08;

/** Two strings of one note whose partial `n` differs by `beatsPerSec`. */
function unison(key: number, n: number, beatsPerSec: number, durationS: number, seed = 1) {
  const f0 = equalTemperedHz(key);
  const b = defaultInharmonicity(key);
  const fn = partialHz(f0, b, n);
  const detuned = f0 * ((fn + beatsPerSec) / fn);
  const samples = synthesizeStrike({
    strings: [
      { f0Hz: f0, b },
      { f0Hz: detuned, b, gain: 0.8 },
    ],
    sampleRate: SR,
    durationS: SKIP_S + durationS,
    seed,
    snrDb: 20,
    highPassHz: 100,
    sustain: 4,
  });
  return { samples, partial: fn };
}

describe('estimateBeats — acceptance: 0.3 to 5 beats/s within ±10 %', () => {
  const cases = [0.3, 0.5, 0.8, 1, 1.5, 2, 3, 4, 5].flatMap((rate) => [
    { key: 40, n: 2, rate },
    { key: 49, n: 1, rate },
    { key: 61, n: 1, rate },
  ]);

  it.each(cases)('key $key, partial $n, $rate beats/s', ({ key, n, rate }) => {
    const durationS = Math.max(3, 3 / rate);
    const { samples, partial } = unison(key, n, rate, durationS, key + Math.round(rate * 10));
    const estimate = estimateBeats(samples, SR, Math.round(SKIP_S * SR), Math.round(durationS * SR), partial);
    expect(estimate).not.toBeNull();
    expect(Math.abs((estimate?.beatsPerSec ?? 0) / rate - 1)).toBeLessThan(0.1);
    expect(estimate?.strength).toBeGreaterThan(0.5);
  });
});

describe('estimateBeats — edge cases', () => {
  it('reports a weak modulation for a single string', () => {
    const f0 = equalTemperedHz(49);
    const samples = synthesizeStrike({ strings: [{ f0Hz: f0, b: 4e-4 }], sampleRate: SR, durationS: 4, seed: 2, snrDb: 30, sustain: 4 });
    const estimate = estimateBeats(samples, SR, Math.round(SKIP_S * SR), 3 * SR, partialHz(f0, 4e-4, 1));
    expect(estimate?.strength ?? 0).toBeLessThan(0.5);
  });

  it('returns null when the signal is too short for any rate', () => {
    const { samples, partial } = unison(49, 1, 2, 1);
    expect(estimateBeats(samples, SR, 0, Math.round(0.25 * SR), partial)).toBeNull();
    expect(estimateBeats(samples, SR, 0, Math.round(0.85 * SR), partial)).toBeNull(); // room for no rate ≤ 8/s
  });

  it('gives a flat floor envelope for silence', () => {
    const envelope = partialEnvelopeDb(new Float32Array(2 * SR), SR, 0, 2 * SR, 440);
    expect(envelope.every((v) => v === -40)).toBe(true);
    expect(estimateBeats(new Float32Array(4 * SR), SR, 0, 4 * SR, 440)?.strength ?? 0).toBe(0);
  });
});
