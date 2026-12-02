import { describe, expect, it } from 'vitest';
import { fft, isPowerOfTwo, nextPowerOfTwo } from '../../src/dsp/fft.ts';
import { blackman, dbAt, findPeak, localFloorDb, powerSpectrum } from '../../src/dsp/spectrum.ts';

const SR = 48_000;

function sine(freqHz: number, length: number, amplitude = 1, phase = 0.3): Float64Array {
  const out = new Float64Array(length);
  for (let i = 0; i < length; i++) out[i] = amplitude * Math.sin((2 * Math.PI * freqHz * i) / SR + phase);
  return out;
}

describe('fft', () => {
  it('matches a direct DFT on a small random vector', () => {
    const n = 16;
    const re = new Float64Array(n).map((_, i) => Math.sin(i * 1.7) + 0.2 * i);
    const im = new Float64Array(n).map((_, i) => Math.cos(i * 0.9));
    const [r0, i0] = [Float64Array.from(re), Float64Array.from(im)];
    fft(re, im);
    for (let k = 0; k < n; k++) {
      let sr = 0;
      let si = 0;
      for (let t = 0; t < n; t++) {
        const a = (-2 * Math.PI * k * t) / n;
        sr += (r0[t] as number) * Math.cos(a) - (i0[t] as number) * Math.sin(a);
        si += (r0[t] as number) * Math.sin(a) + (i0[t] as number) * Math.cos(a);
      }
      expect(re[k]).toBeCloseTo(sr, 9);
      expect(im[k]).toBeCloseTo(si, 9);
    }
  });

  it('rejects sizes that are not powers of two', () => {
    expect(() => fft(new Float64Array(12), new Float64Array(12))).toThrow(RangeError);
    expect(() => fft(new Float64Array(16), new Float64Array(8))).toThrow(RangeError);
  });

  it('computes powers of two', () => {
    expect(isPowerOfTwo(1024)).toBe(true);
    expect(isPowerOfTwo(1000)).toBe(false);
    expect(nextPowerOfTwo(1000)).toBe(1024);
    expect(nextPowerOfTwo(1)).toBe(1);
  });
});

describe('powerSpectrum + findPeak', () => {
  it.each([27.5, 110.3, 440, 1234.56, 4186])('locates a %f Hz sine within 0.01 cent', (freqHz) => {
    // Window length as used by the analysis: 1 s below 55 Hz, 0.2 s elsewhere here.
    const length = freqHz < 55 ? 48_000 : 9600;
    const spectrum = powerSpectrum(sine(freqHz, length), SR, 0, length);
    const peak = findPeak(spectrum, freqHz * 0.95, freqHz * 1.05);
    expect(peak).not.toBeNull();
    const cents = 1200 * Math.log2((peak?.freqHz ?? 0) / freqHz);
    expect(Math.abs(cents)).toBeLessThan(0.01);
  });

  it('reports the amplitude of a unit sine near −6 dB', () => {
    const spectrum = powerSpectrum(sine(1000, 4800), SR, 0, 4800);
    expect(findPeak(spectrum, 900, 1100)?.db).toBeCloseTo(-6.02, 1);
    expect(dbAt(spectrum, 1000)).toBeCloseTo(-6.02, 0);
  });

  it('returns null when the maximum is on the edge of the range', () => {
    const spectrum = powerSpectrum(sine(1000, 4800), SR, 0, 4800);
    expect(findPeak(spectrum, 1005, 1200)).toBeNull();
    expect(findPeak(spectrum, 1000, 1000.5)).toBeNull();
  });

  it('handles silence and out-of-range lookups', () => {
    const spectrum = powerSpectrum(new Float64Array(256), SR, 0, 256);
    expect(dbAt(spectrum, 1000)).toBe(-300);
    expect(dbAt(spectrum, 30_000)).toBe(-300);
    expect(dbAt(spectrum, -5)).toBe(-300);
  });

  it('rejects segments outside the buffer', () => {
    expect(() => powerSpectrum(new Float64Array(100), SR, 50, 80)).toThrow(RangeError);
    expect(() => powerSpectrum(new Float64Array(100), SR, -1, 50)).toThrow(RangeError);
    expect(() => powerSpectrum(new Float64Array(100), SR, 0, 8)).toThrow(RangeError);
  });

  it('estimates a local noise floor far below a clean peak', () => {
    const spectrum = powerSpectrum(sine(1000, 4800), SR, 0, 4800);
    expect(localFloorDb(spectrum, 1000, 200, 50)).toBeLessThan(-80);
    expect(localFloorDb(spectrum, 1000, 10, 50)).toBe(-300);
  });

  it('caches and normalises the Blackman window', () => {
    const w = blackman(64);
    expect(blackman(64)).toBe(w);
    expect(w.reduce((s, x) => s + x, 0)).toBeCloseTo(1, 12);
  });
});
