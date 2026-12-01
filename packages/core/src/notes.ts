/**
 * Piano key naming. Key 1 is A0 (la −1), key 49 is A4 (la 3), key 88 is C8 (do 7).
 * The French octave number is the international one minus 1.
 */

export const KEY_MIN = 1;
export const KEY_MAX = 88;
export const A4_KEY = 49;

const FR_NAMES = ['do', 'do♯', 'ré', 'ré♯', 'mi', 'fa', 'fa♯', 'sol', 'sol♯', 'la', 'la♯', 'si'] as const;
const INTL_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'] as const;

const FR_BASE: Readonly<Record<string, number>> = { do: 0, re: 2, mi: 4, fa: 5, sol: 7, la: 9, si: 11 };
const INTL_BASE: Readonly<Record<string, number>> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

export type NoteName = {
  readonly fr: string;
  readonly intl: string;
  /** « la 3 (A4) » */
  readonly label: string;
};

export function assertKey(key: number): void {
  if (!Number.isInteger(key) || key < KEY_MIN || key > KEY_MAX) {
    throw new RangeError(`key must be an integer in ${KEY_MIN}..${KEY_MAX}, got ${key}`);
  }
}

export function keyToMidi(key: number): number {
  assertKey(key);
  return key + 20;
}

/** Formats an octave number with a true minus sign (U+2212). */
function formatOctave(octave: number): string {
  return octave < 0 ? `−${-octave}` : String(octave);
}

export function noteName(key: number): NoteName {
  const midi = keyToMidi(key);
  const pitchClass = midi % 12;
  const intlOctave = Math.floor(midi / 12) - 1;
  const fr = `${FR_NAMES[pitchClass]} ${formatOctave(intlOctave - 1)}`;
  const intl = `${INTL_NAMES[pitchClass]}${intlOctave}`;
  return { fr, intl, label: `${fr} (${intl})` };
}

function stripAccents(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '');
}

function accidentalOffset(accidental: string): number | null {
  if (accidental === '') return 0;
  if (accidental === '#' || accidental === '♯') return 1;
  if (accidental === 'b' || accidental === '♭') return -1;
  return null;
}

function keyFromParts(pitchClass: number, intlOctave: number): number | null {
  const key = (intlOctave + 1) * 12 + pitchClass - 20;
  return key >= KEY_MIN && key <= KEY_MAX ? key : null;
}

const FR_PATTERN = /^(do|re|mi|fa|sol|la|si)\s*([#♯b♭]?)\s*([-−]?\d)$/;
const INTL_PATTERN = /^([a-g])([#♯b♭]?)(\d)$/;

/**
 * Parses « la 3 », « do♯ 3 », « re 2 », « sib 2 », « A4 », « C#4 », « Bb0 ».
 * Returns the key number, or null if the text is not a note on an 88-key piano.
 */
export function parseNote(input: string): number | null {
  const text = stripAccents(input.trim().toLowerCase());

  const fr = FR_PATTERN.exec(text);
  if (fr) {
    const [, name = '', accidental = '', octave = ''] = fr;
    const base = FR_BASE[name];
    const offset = accidentalOffset(accidental);
    if (base === undefined || offset === null) return null;
    return keyFromParts(base + offset, Number(octave.replace('−', '-')) + 1);
  }

  const intl = INTL_PATTERN.exec(text);
  if (intl) {
    const [, name = '', accidental = '', octave = ''] = intl;
    const base = INTL_BASE[name];
    const offset = accidentalOffset(accidental);
    if (base === undefined || offset === null) return null;
    return keyFromParts(base + offset, Number(octave));
  }

  return null;
}

/** Equal-tempered fundamental of a key, without stretch. */
export function equalTemperedHz(key: number, a4Hz = 440): number {
  assertKey(key);
  return a4Hz * 2 ** ((key - A4_KEY) / 12);
}

/** Signed distance in cents from `refHz` to `freqHz`. */
export function centsBetween(freqHz: number, refHz: number): number {
  return 1200 * Math.log2(freqHz / refHz);
}
