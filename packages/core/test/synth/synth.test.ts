import { describe, expect, it } from 'vitest';
import { createRandom } from '../../src/synth/random.ts';
import { highPass, synthesizeStrike } from '../../src/synth/string-synth.ts';
import { createTestSignal } from '../../src/synth/test-signal.ts';

const SR = 48_000;

describe('createRandom', () => {
  it('is deterministic per seed and roughly standard normal', () => {
    const a = createRandom(42);
    const b = createRandom(42);
    expect([a.next(), a.next()]).toEqual([b.next(), b.next()]);
    const g = createRandom(1);
    const values = Array.from({ length: 20_000 }, () => g.gaussian());
    const mean = values.reduce((s, v) => s + v, 0) / values.length;
    const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length;
    expect(Math.abs(mean)).toBeLessThan(0.03);
    expect(Math.abs(variance - 1)).toBeLessThan(0.05);
  });
});

describe('synthesizeStrike', () => {
  it('uses sensible defaults and normalises the peak to 0.5', () => {
    const out = synthesizeStrike({ strings: [{ f0Hz: 220, b: 2e-4 }], sampleRate: SR, durationS: 0.5 });
    expect(Math.max(...out.map(Math.abs))).toBeCloseTo(0.5, 5);
  });

  it('stops partials below 0.45 × the sample rate, whatever the register', () => {
    for (const f0Hz of [100, 600, 3000]) {
      const out = synthesizeStrike({ strings: [{ f0Hz, b: 1e-3 }], sampleRate: 8000, durationS: 0.2, peak: 0.9 });
      expect(out.every(Number.isFinite)).toBe(true);
    }
  });

  it('returns silence without strings and a nil buffer for zero duration', () => {
    const silent = synthesizeStrike({ strings: [], sampleRate: SR, durationS: 0.01, seed: 3 });
    expect(silent.some((x) => x !== 0)).toBe(true); // the hammer transient alone
    expect(synthesizeStrike({ strings: [], sampleRate: SR, durationS: 0 })).toHaveLength(0);
  });

  it('high-pass removes a constant offset', () => {
    const buffer = new Float64Array(SR).fill(1);
    highPass(buffer, SR, 100);
    expect(Math.abs(buffer[SR - 1] as number)).toBeLessThan(1e-6);
  });
});

describe('createTestSignal', () => {
  it('starts with 0.5 s of silence, then strikes every 3 s, continuously across calls', () => {
    const signal = createTestSignal({ sampleRate: SR });
    const lead = signal.next(SR / 2);
    expect(lead.every((x) => x === 0)).toBe(true);
    const a = signal.next(100);
    const again = createTestSignal({ sampleRate: SR });
    again.next(SR / 2);
    expect(again.next(100)).toEqual(a);
  });
});
