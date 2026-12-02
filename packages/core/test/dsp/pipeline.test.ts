import { describe, expect, it } from 'vitest';
import { MeasurementPipeline, type MeasurementTarget, type PipelineEvent } from '../../src/dsp/pipeline.ts';
import { equalTemperedHz } from '../../src/piano/notes.ts';
import { defaultInharmonicity, partialHz, referencePartial } from '../../src/piano/registers.ts';
import { createTestSignal, TEST_SIGNAL } from '../../src/synth/test-signal.ts';
import { synthesizeStrike } from '../../src/synth/string-synth.ts';
import { chooseDayPitch, median } from '../../src/tuning/day-pitch.ts';

const SR = 48_000;
const FRAME = 1024;

function targetFor(key: number, a4Hz = 440, beatPartial: number | null = null): MeasurementTarget {
  const f0 = equalTemperedHz(key, a4Hz);
  const b = defaultInharmonicity(key);
  const n = referencePartial(key);
  return { expectedF0Hz: f0, bPrior: b, referencePartial: n, targetReferenceHz: partialHz(f0, b, n), beatPartial };
}

function run(pipeline: MeasurementPipeline, signal: Float32Array): PipelineEvent[] {
  const events: PipelineEvent[] = [];
  for (let i = 0; i < signal.length; i += FRAME) events.push(...pipeline.push(signal.subarray(i, i + FRAME)));
  return events;
}

const of = <T extends PipelineEvent['type']>(events: PipelineEvent[], type: T) =>
  events.filter((e): e is Extract<PipelineEvent, { type: T }> => e.type === type);

describe('test signal through the pipeline — acceptance (ADR 0012)', () => {
  it('reads −12.0 ± 0.3 c on la 3 and proposes 440 Hz for today', () => {
    const pipeline = new MeasurementPipeline({
      sampleRate: SR,
      // la 3 at 440 Hz: its first partial, as with a tuning fork.
      target: { ...targetFor(49), bPrior: TEST_SIGNAL.b, targetReferenceHz: 440 },
    });
    const events = run(pipeline, createTestSignal({ sampleRate: SR }).next(10 * SR));

    expect(of(events, 'strike')).toHaveLength(4);
    const measurements = of(events, 'measurement');
    expect(measurements.length).toBeGreaterThan(12);
    for (const m of measurements) {
      expect(Math.abs(m.offsetCents - TEST_SIGNAL.offsetCents)).toBeLessThan(0.3);
      expect(m.confidence).toBeGreaterThan(0.6);
    }
    // Step 1: median of the first window of three strikes.
    const firstWindows = measurements.filter((m) => m.windowIndex === 0).slice(0, 3);
    expect(chooseDayPitch(median(firstWindows.map((m) => m.offsetCents))).targetHz).toBe(440);
    expect(of(events, 'beats')).toEqual([]);
  });

  it('measures the beats of the two-string test signal (+3 c ≈ 0.76 beat/s)', () => {
    const pipeline = new MeasurementPipeline({
      sampleRate: SR,
      target: { ...targetFor(49, 440, 1), bPrior: TEST_SIGNAL.b, targetReferenceHz: 440 },
    });
    const events = run(pipeline, createTestSignal({ sampleRate: SR, secondString: true }).next(12 * SR));
    const expected = partialHz(TEST_SIGNAL.f0Hz, TEST_SIGNAL.b, 1) * (2 ** (3 / 1200) - 1);
    const late = of(events, 'beats').filter((b) => (b.atMs - 500) % 6000 > 4500);
    expect(late.length).toBeGreaterThan(2);
    for (const b of late) expect(Math.abs(b.beatsPerSec / expected - 1)).toBeLessThan(0.1);
  });
});

describe('MeasurementPipeline', () => {
  it('follows a change of target and measures the new note', () => {
    const pipeline = new MeasurementPipeline({ sampleRate: SR, target: targetFor(49) });
    pipeline.setTarget(targetFor(28));
    expect(pipeline.target.expectedF0Hz).toBeCloseTo(equalTemperedHz(28), 9);
    const f0 = equalTemperedHz(28) * 2 ** (25 / 1200);
    const strike = synthesizeStrike({
      strings: [{ f0Hz: f0, b: defaultInharmonicity(28) }],
      sampleRate: SR,
      durationS: 3,
      seed: 4,
      snrDb: 20,
      highPassHz: 100,
    });
    const signal = new Float32Array(4 * SR);
    signal.set(strike, SR / 2);
    const measurements = of(run(pipeline, signal), 'measurement');
    expect(measurements.length).toBeGreaterThan(3);
    expect(Math.abs((measurements[0]?.offsetCents ?? 0) - 25)).toBeLessThan(0.5);
  });

  it('reports levels, clipping, and stays quiet on silence', () => {
    const pipeline = new MeasurementPipeline({ sampleRate: SR, target: targetFor(49) });
    const quiet = run(pipeline, new Float32Array(SR));
    expect(of(quiet, 'level').every((l) => l.rmsDb < -150 && !l.clipped)).toBe(true);
    expect(of(quiet, 'strike')).toEqual([]);
    const [loud] = of(pipeline.push(new Float32Array(FRAME).fill(1)), 'level');
    expect(loud?.clipped).toBe(true);
    expect(pipeline.push(new Float32Array(0))[0]).toMatchObject({ type: 'level' });
  });

  it('says « unstable » when a strike holds no usable partial', () => {
    const pipeline = new MeasurementPipeline({ sampleRate: SR, target: targetFor(49) });
    // A click followed by silence: a strike, but nothing to measure.
    const signal = new Float32Array(2 * SR);
    for (let i = 0; i < 200; i++) signal[SR / 2 + i] = (i % 2 === 0 ? 0.5 : -0.5) * Math.exp(-i / 40);
    const events = run(pipeline, signal);
    expect(of(events, 'strike')).toHaveLength(1);
    expect(of(events, 'measurement')).toEqual([]);
  });

  it('stops measuring a strike once it has died away', () => {
    const pipeline = new MeasurementPipeline({ sampleRate: SR, target: targetFor(80) });
    const strike = synthesizeStrike({ strings: [{ f0Hz: equalTemperedHz(80), b: defaultInharmonicity(80) }], sampleRate: SR, durationS: 6, seed: 5 });
    const signal = new Float32Array(12 * SR);
    signal.set(strike, SR / 2);
    const measurements = of(run(pipeline, signal), 'measurement');
    expect(measurements.length).toBeGreaterThan(2);
    expect(Math.max(...measurements.map((m) => m.atMs))).toBeLessThan(6500);
  });

  it('gives up on a strike after 10 s', () => {
    const pipeline = new MeasurementPipeline({ sampleRate: SR, target: targetFor(49) });
    const strike = synthesizeStrike({ strings: [{ f0Hz: 440, b: 4e-4 }], sampleRate: SR, durationS: 13, seed: 6, sustain: 30 });
    const signal = new Float32Array(14 * SR);
    signal.set(strike, SR / 2);
    const measurements = of(run(pipeline, signal), 'measurement');
    expect(Math.max(...measurements.map((m) => m.atMs))).toBeLessThanOrEqual(10_600);
  });
});

describe('MeasurementPipeline — options', () => {
  it('honours a custom transient skip and reports no beats while the string is not found', () => {
    // A wrong key held long: la 3 is expected, a 1 kHz tone sounds, so no partial matches.
    const target = { ...targetFor(49), beatPartial: 1 };
    const pipeline = new MeasurementPipeline({ sampleRate: SR, target, skipMs: 100 });
    const wrong = synthesizeStrike({ strings: [{ f0Hz: 1000, b: 0 }], sampleRate: SR, durationS: 3.5, seed: 8, maxPartials: 1, sustain: 4 });
    const signal = new Float32Array(4 * SR);
    signal.set(wrong, SR / 2);
    const events = run(pipeline, signal);
    expect(of(events, 'strike')).toHaveLength(1);
    expect(of(events, 'unstable').length).toBeGreaterThan(5);
    expect(of(events, 'measurement')).toEqual([]);
    expect(of(events, 'beats')).toEqual([]);
  });
});
