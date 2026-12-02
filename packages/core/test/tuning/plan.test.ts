import { describe, expect, it } from 'vitest';
import {
  defaultProfile,
  itemId,
  itemLabel,
  overtensionCents,
  passItems,
  profileProblems,
  referenceString,
  stringCount,
  stringsOf,
  toleranceCents,
  type Profile,
} from '../../src/tuning/plan.ts';

const profile: Profile = { keyCount: 85, firstBichordKey: 9, firstTrichordKey: 29, lastWoundKey: 28, mutes: 'wedges' };

describe('strings of a key', () => {
  it('has one, two, then three strings, reference first', () => {
    expect([stringCount(profile, 8), stringCount(profile, 9), stringCount(profile, 29)]).toEqual([1, 2, 3]);
    expect(stringsOf(profile, 1)).toEqual(['milieu']);
    expect(stringsOf(profile, 20)).toEqual(['laterale_grave', 'laterale_aigue']);
    expect(stringsOf(profile, 49)).toEqual(['milieu', 'laterale_grave', 'laterale_aigue']);
    expect(referenceString(profile, 20)).toBe('laterale_grave');
  });
});

describe('passes', () => {
  it('raises every string, from the bass up, the reference string first', () => {
    const items = passItems(profile, 'remontee');
    expect(items).toHaveLength(8 + 20 * 2 + 57 * 3);
    expect(items.slice(0, 2)).toEqual([
      { key: 1, string: 'milieu', mode: 'single' },
      { key: 2, string: 'milieu', mode: 'single' },
    ]);
    expect(items.filter((i) => i.key === 49).map((i) => i.string)).toEqual(['milieu', 'laterale_grave', 'laterale_aigue']);
  });

  it('fine-tunes only the reference strings', () => {
    const items = passItems(profile, 'finition');
    expect(items).toHaveLength(85);
    expect(items[19]).toEqual({ key: 20, string: 'laterale_grave', mode: 'single' });
  });

  it('matches then listens together for each side string', () => {
    const items = passItems(profile, 'unissons');
    expect(items).toHaveLength(20 * 2 + 57 * 4);
    expect(items.filter((i) => i.key === 49)).toEqual([
      { key: 49, string: 'laterale_grave', mode: 'match' },
      { key: 49, string: 'laterale_grave', mode: 'together' },
      { key: 49, string: 'laterale_aigue', mode: 'match' },
      { key: 49, string: 'laterale_aigue', mode: 'together' },
    ]);
    expect(itemId('unissons', items[0]!)).toBe('unissons:9:laterale_aigue:match');
  });
});

describe('tolerances and over-tension', () => {
  it.each([
    ['remontee', 49, 5],
    ['finition', 49, 1],
    ['finition', 28, 1],
    ['finition', 64, 1],
    ['finition', 13, 2],
    ['finition', 76, 2],
    ['finition', 1, 3],
    ['finition', 88, 3],
    ['unissons', 40, 1],
  ] as const)('%s, key %i: ±%i c', (pass, key, tolerance) => {
    expect(toleranceCents(pass, key)).toBe(tolerance);
  });

  it('aims 25 % above when raising, capped at 8 c, never when lowering', () => {
    const settings = { percent: 25, capCents: 8 };
    expect(overtensionCents(-20, settings)).toBe(5);
    expect(overtensionCents(-60, settings)).toBe(8);
    expect(overtensionCents(10, settings)).toBe(0);
    expect(overtensionCents(0, settings)).toBe(0);
  });
});

describe('profile', () => {
  it('accepts the default and reports inconsistencies in French', () => {
    expect(profileProblems(defaultProfile())).toEqual([]);
    expect(profileProblems({ ...profile, firstBichordKey: 0, firstTrichordKey: 90, lastWoundKey: 86 })).toEqual([
      'Première note à 2 cordes hors du clavier.',
      'Première note à 3 cordes hors du clavier.',
      'Dernière corde filée hors du clavier.',
    ]);
    expect(profileProblems({ ...profile, firstBichordKey: 30, firstTrichordKey: 20 })).toEqual([
      'Les notes à 3 cordes doivent venir après les notes à 2 cordes.',
    ]);
  });

  it('names the string only when the key has several', () => {
    expect(itemLabel(profile, { key: 1, string: 'milieu', mode: 'single' })).toBe('la −1 (A0)');
    expect(itemLabel(profile, { key: 41, string: 'laterale_aigue', mode: 'match' })).toBe('do♯ 3 (C♯4), latérale aiguë');
    expect(itemLabel(profile, { key: 41, string: 'milieu', mode: 'single' })).toBe('do♯ 3 (C♯4), corde du milieu');
  });
});
