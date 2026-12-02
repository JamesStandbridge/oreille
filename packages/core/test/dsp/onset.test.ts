import { describe, expect, it } from 'vitest';
import { OnsetDetector } from '../../src/dsp/onset.ts';
import { equalTemperedHz } from '../../src/piano/notes.ts';
import { defaultInharmonicity } from '../../src/piano/registers.ts';
import { createRandom } from '../../src/synth/random.ts';
import { synthesizeStrike } from '../../src/synth/string-synth.ts';

const SR = 48_000;

/** Strikes laid end to end over a noise bed; each strike starts at a known sample. */
function strikeTrain(keys: readonly number[], spacingS: number, gains: readonly number[] = []): { signal: Float32Array; starts: number[] } {
  const total = Math.round((keys.length * spacingS + 1) * SR);
  const signal = new Float32Array(total);
  const random = createRandom(9);
  for (let i = 0; i < total; i++) signal[i] = 0.0005 * random.gaussian();
  const starts: number[] = [];
  keys.forEach((key, index) => {
    const start = Math.round((0.5 + index * spacingS) * SR);
    starts.push(start);
    // Each strike rings until the next one replaces it (a re-struck key), the last one to the end.
    const end = index === keys.length - 1 ? total : Math.round((0.5 + (index + 1) * spacingS) * SR);
    const strike = synthesizeStrike({
      strings: [{ f0Hz: equalTemperedHz(key), b: defaultInharmonicity(key) }],
      sampleRate: SR,
      durationS: (end - start) / SR,
      seed: key,
      peak: gains[index] ?? 0.4,
    });
    for (let i = 0; i < strike.length; i++) signal[start + i] = (strike[i] as number) + (signal[start + i] as number);
  });
  return { signal, starts };
}

function detect(signal: Float32Array, chunk = 1024): number[] {
  const detector = new OnsetDetector({ sampleRate: SR });
  const found: number[] = [];
  for (let i = 0; i < signal.length; i += chunk) found.push(...detector.push(signal.subarray(i, i + chunk)));
  return found;
}

describe('OnsetDetector', () => {
  it('finds every strike of a train across the keyboard within 15 ms', () => {
    const keys = [1, 12, 25, 40, 49, 61, 73, 85, 88];
    const { signal, starts } = strikeTrain(keys, 3);
    const found = detect(signal);
    expect(found).toHaveLength(starts.length);
    found.forEach((at, i) => expect(Math.abs(at - (starts[i] as number)) / SR).toBeLessThan(0.015));
  });

  it('catches a soft strike after a loud one, and repeated strikes of one note', () => {
    const { signal, starts } = strikeTrain([49, 49, 49, 40], 1.2, [0.6, 0.08, 0.5, 0.5]);
    expect(detect(signal, 128)).toHaveLength(starts.length);
  });

  it('stays silent on noise alone and on silence', () => {
    const random = createRandom(3);
    const noise = new Float32Array(5 * SR).map(() => 0.01 * random.gaussian());
    expect(detect(noise)).toEqual([]);
    expect(detect(new Float32Array(2 * SR))).toEqual([]);
  });

  it('exposes its sample rate', () => {
    expect(new OnsetDetector({ sampleRate: 44_100 }).sampleRate).toBe(44_100);
  });
});
