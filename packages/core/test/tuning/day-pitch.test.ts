import { describe, expect, it } from 'vitest';
import { chooseDayPitch, maxTargetHz, median } from '../../src/tuning/day-pitch.ts';

describe('chooseDayPitch (ADR 0006)', () => {
  it.each([
    [0, 0, 'standard'],
    [-12, 0, 'standard'],
    [14.9, 0, 'standard'],
    [-14.9, 0, 'standard'],
    [-15, -7.5, 'halfway'],
    [-40, -20, 'halfway'],
    [-50, -25, 'halfway'],
    [-50.1, -20.1, 'partialRaise'],
    [-120, -90, 'partialRaise'],
    [15, 0, 'lowerToStandard'],
    [32, 0, 'lowerToStandard'],
  ] as const)('measured %f c → target %f c (%s)', (measured, target, rule) => {
    const pitch = chooseDayPitch(measured);
    expect(pitch.targetCents).toBeCloseTo(target, 9);
    expect(pitch.rule).toBe(rule);
    expect(pitch.targetHz).toBeCloseTo(440 * 2 ** (target / 1200), 9);
  });

  it('proposes 440 Hz for the test signal (−12 c)', () => {
    expect(chooseDayPitch(-12).targetHz).toBe(440);
  });
});

describe('maxTargetHz', () => {
  it('allows at most 30 c above today’s pitch, and never forbids 440', () => {
    expect(maxTargetHz(-12)).toBeCloseTo(440 * 2 ** (18 / 1200), 9);
    expect(maxTargetHz(-80)).toBe(440);
    expect(maxTargetHz(10)).toBeCloseTo(440 * 2 ** (40 / 1200), 9);
  });
});

describe('median', () => {
  it('takes the middle of three strikes and averages an even count', () => {
    expect(median([-11.8, -12.4, -12.0])).toBe(-12.0);
    expect(median([1, 3])).toBe(2);
    expect(() => median([])).toThrow(RangeError);
  });
});
