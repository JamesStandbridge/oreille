import { describe, expect, it } from 'vitest';
import { equalTemperedHz, keyToMidi, noteName, parseNote } from '../../src/piano/notes.ts';

describe('noteName', () => {
  it.each([
    [1, 'la −1', 'A0'],
    [2, 'la♯ −1', 'A♯0'],
    [3, 'si −1', 'B0'],
    [4, 'do 0', 'C1'],
    [40, 'do 3', 'C4'],
    [41, 'do♯ 3', 'C♯4'],
    [42, 'ré 3', 'D4'],
    [49, 'la 3', 'A4'],
    [85, 'la 6', 'A7'],
    [88, 'do 7', 'C8'],
  ])('key %i → %s (%s)', (key, fr, intl) => {
    expect(noteName(key)).toEqual({ fr, intl, label: `${fr} (${intl})` });
  });

  it('rejects keys outside 1..88', () => {
    expect(() => noteName(0)).toThrow(RangeError);
    expect(() => noteName(89)).toThrow(RangeError);
    expect(() => noteName(1.5)).toThrow(RangeError);
  });
});

describe('keyToMidi', () => {
  it('maps A0 to 21 and C8 to 108', () => {
    expect(keyToMidi(1)).toBe(21);
    expect(keyToMidi(88)).toBe(108);
  });
});

describe('parseNote', () => {
  it('round-trips every key through both naming systems', () => {
    for (let key = 1; key <= 88; key++) {
      const { fr, intl } = noteName(key);
      expect(parseNote(fr)).toBe(key);
      expect(parseNote(intl)).toBe(key);
    }
  });

  it.each([
    ['A4', 49],
    ['a4', 49],
    ['A#0', 2],
    ['Bb0', 2],
    ['la -1', 1],
    ['la−1', 1],
    ['do# 3', 41],
    ['re 3', 42],
    ['RÉ 3', 42],
    ['sib 2', 38],
    ['  sol 3 ', 47],
    ['Cb1', 3],
    ['si# 2', 40],
  ])('parses %j as key %i', (input, key) => {
    expect(parseNote(input)).toBe(key);
  });

  it.each(['', 'H4', 'A9', 'la 8', 'do', 'C', 'Cb0', 'A0x'])('returns null for %j', (input) => {
    expect(parseNote(input)).toBeNull();
  });
});

describe('equalTemperedHz', () => {
  it('gives 440 Hz for A4 and halves per octave', () => {
    expect(equalTemperedHz(49)).toBe(440);
    expect(equalTemperedHz(37)).toBeCloseTo(220, 10);
    expect(equalTemperedHz(1)).toBeCloseTo(27.5, 10);
  });

  it('scales with the A4 reference', () => {
    expect(equalTemperedHz(61, 436)).toBeCloseTo(872, 10);
  });
});
