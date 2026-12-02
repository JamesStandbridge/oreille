/**
 * The work plan of step 4 (ADR 0007, 0008): which string to tune, in which order, with which
 * tolerance, for each pass. Pure.
 */
import { assertKey, noteName } from '../piano/notes.ts';

export type KeyCount = 85 | 88;
export type MuteProtocol = 'wedges' | 'strip';
export type StringRole = 'milieu' | 'laterale_grave' | 'laterale_aigue';
export type Pass = 'remontee' | 'finition' | 'unissons';
/** single: one string alone; match: a side string alone, on the reference string's measured
 *  pitch; together: both strings sounding, until the beats vanish. */
export type WorkMode = 'single' | 'match' | 'together';

export type Profile = {
  readonly keyCount: KeyCount;
  readonly firstBichordKey: number;
  readonly firstTrichordKey: number;
  readonly lastWoundKey: number;
  readonly mutes: MuteProtocol;
};

export type WorkItem = { readonly key: number; readonly string: StringRole; readonly mode: WorkMode };

export const PASSES: readonly Pass[] = ['remontee', 'finition', 'unissons'];

/** A typical upright: single strings in the low bass, pairs, then triples. */
export function defaultProfile(): Profile {
  return { keyCount: 88, firstBichordKey: 9, firstTrichordKey: 29, lastWoundKey: 28, mutes: 'wedges' };
}

/** Problems with a profile, in French, or an empty list. */
export function profileProblems(profile: Profile): string[] {
  const problems: string[] = [];
  const inRange = (key: number) => Number.isInteger(key) && key >= 1 && key <= profile.keyCount;
  if (!inRange(profile.firstBichordKey)) problems.push('Première note à 2 cordes hors du clavier.');
  if (!inRange(profile.firstTrichordKey)) problems.push('Première note à 3 cordes hors du clavier.');
  if (!inRange(profile.lastWoundKey)) problems.push('Dernière corde filée hors du clavier.');
  if (profile.firstTrichordKey < profile.firstBichordKey) problems.push('Les notes à 3 cordes doivent venir après les notes à 2 cordes.');
  return problems;
}

export function stringCount(profile: Profile, key: number): 1 | 2 | 3 {
  assertKey(key);
  if (key >= profile.firstTrichordKey) return 3;
  return key >= profile.firstBichordKey ? 2 : 1;
}

/** Strings of a key, reference first: the middle one of three, the lower one of two. */
export function stringsOf(profile: Profile, key: number): StringRole[] {
  switch (stringCount(profile, key)) {
    case 1:
      return ['milieu'];
    case 2:
      return ['laterale_grave', 'laterale_aigue'];
    case 3:
      return ['milieu', 'laterale_grave', 'laterale_aigue'];
  }
}

export function referenceString(profile: Profile, key: number): StringRole {
  return stringsOf(profile, key)[0] as StringRole;
}

/** Every item of a pass, from the bass up. */
export function passItems(profile: Profile, pass: Pass): WorkItem[] {
  const items: WorkItem[] = [];
  for (let key = 1; key <= profile.keyCount; key++) {
    const strings = stringsOf(profile, key);
    if (pass === 'remontee') for (const string of strings) items.push({ key, string, mode: 'single' });
    if (pass === 'finition') items.push({ key, string: strings[0] as StringRole, mode: 'single' });
    if (pass === 'unissons') {
      for (const string of strings.slice(1)) items.push({ key, string, mode: 'match' }, { key, string, mode: 'together' });
    }
  }
  return items;
}

export function itemId(pass: Pass, item: WorkItem): string {
  return `${pass}:${item.key}:${item.string}:${item.mode}`;
}

/** Tolerance in cents (SCOPE §4): ±5 c for the pitch raise; zones for the fine pass. */
export function toleranceCents(pass: Pass, key: number): number {
  assertKey(key);
  if (pass === 'remontee') return 5;
  if (key >= 28 && key <= 64) return 1; // do 2 – do 5 (C3–C6)
  if (key >= 13 && key <= 76) return 2; // la 0 – si 1, do♯ 5 – do 6
  return 3;
}

export type OvertensionSettings = { readonly percent: number; readonly capCents: number };

export const DEFAULT_OVERTENSION: OvertensionSettings = { percent: 25, capCents: 8 };

/**
 * Over-tension aimed for in the pitch raise (ADR 0007): a share of the correction, capped,
 * only when the string goes up. `initialOffsetCents` is the string's first reading against
 * its target (negative when flat).
 */
export function overtensionCents(initialOffsetCents: number, settings: OvertensionSettings): number {
  if (initialOffsetCents >= 0) return 0;
  return Math.min(settings.capCents, (settings.percent / 100) * -initialOffsetCents);
}

const STRING_FR: Readonly<Record<StringRole, string>> = {
  milieu: 'corde du milieu',
  laterale_grave: 'latérale grave',
  laterale_aigue: 'latérale aiguë',
};

/** « do♯ 3 (C♯4), latérale grave » — the string count decides whether the string is named. */
export function itemLabel(profile: Profile, item: WorkItem): string {
  const { label } = noteName(item.key);
  return stringCount(profile, item.key) === 1 ? label : `${label}, ${STRING_FR[item.string]}`;
}
