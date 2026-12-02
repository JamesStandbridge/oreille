import { describe, expect, it } from 'vitest';
import {
  describeString,
  initialStringState,
  reduceString,
  type StringContext,
  type StringInput,
  type StringState,
} from '../../src/tuning/string-machine.ts';
import { beatTrend, unisonInstruction } from '../../src/tuning/unison.ts';

const ctx: StringContext = {
  toleranceCents: 1,
  aimCents: 0,
  minConfidence: 0.6,
  checksRequired: 2,
  noteLabel: 'la 3 (A4)',
  nextLabel: 'la♯ 3 (A♯4)',
  keyConfirmed: false,
};

/** One strike per entry: [strike time in s, offset in cents], read once at +0.3 s. */
function play(strikes: readonly (readonly [number, number])[], context = ctx, from = initialStringState()): StringState {
  return strikes.reduce<StringState>(
    (state, [atS, offsetCents]) =>
      reduceString(state, { type: 'measurement', atMs: atS * 1000 + 300, strikeAtMs: atS * 1000, offsetCents, confidence: 0.9 }, context),
    from,
  );
}

const say = (state: StringState, context = ctx) => describeString(state, context).instruction;

describe('one string, start to finish', () => {
  it('asks to play first, then to raise, gently near the end, then release and check', () => {
    expect(say(initialStringState())).toEqual({ id: 'JOUE_LA_NOTE', texte: 'Joue la 3 (A4).' });

    let state = play([[0, -12]]);
    expect(say(state)).toEqual({ id: 'MONTER', texte: 'Monte : il manque 12,0 c.' });
    state = play([[2, -2.5]], ctx, state);
    expect(say(state).id).toBe('MONTER_DOUCEMENT');
    state = play([[4, -0.6]], ctx, state);
    expect(state.phase).toBe('release');
    expect(say(state)).toEqual({ id: 'RELACHE_CHEVILLE', texte: 'Juste. Relâche la cheville, puis frappe fort.' });

    state = play([[6, -0.3]], ctx, state);
    expect(say(state)).toEqual({ id: 'FRAPPE_FORT', texte: 'Frappe fort encore une fois.' });
    state = play([[8, 0.2]], ctx, state);
    expect(state.phase).toBe('validated');
    expect(say(state).texte).toBe('Corde validée. Suivante : la♯ 3 (A♯4).');
    expect(say(state, { ...ctx, nextLabel: null }).id).toBe('NOTE_TERMINEE');
  });

  it('goes back to the approach when a check strike has moved', () => {
    const state = play([[0, -5], [2, 0.5], [4, -1.8]]);
    expect(state.phase).toBe('approach');
    expect(say(state).id).toBe('MONTER_DOUCEMENT');
  });

  it('asks to lower when sharp, with the over-tension aim taken into account', () => {
    expect(say(play([[0, 9]])).texte).toBe('Descends : 9,0 c de trop.');
    expect(say(play([[0, 1.5]])).id).toBe('DESCENDRE_DOUCEMENT');
    const pass1 = { ...ctx, toleranceCents: 5, aimCents: 3 };
    expect(play([[0, 4]], pass1).phase).toBe('release');
    expect(say(play([[0, -30]], pass1), pass1).texte).toBe('Monte : il manque 33,0 c.');
  });

  it('ignores low-confidence readings and later readings of the same strike in check', () => {
    const unsure: StringInput = { type: 'measurement', atMs: 300, strikeAtMs: 0, offsetCents: -40, confidence: 0.2 };
    expect(reduceString(initialStringState(), unsure, ctx)).toEqual(initialStringState());

    const released = play([[0, 0.4]]);
    const sameStrike = reduceString(released, { type: 'measurement', atMs: 500, strikeAtMs: 0, offsetCents: 0.3, confidence: 0.9 }, ctx);
    expect(sameStrike.phase).toBe('release');
    expect(sameStrike.checksPassed).toBe(0);
  });
});

describe('several readings of one strike', () => {
  const reading = (atMs: number, offsetCents: number): StringInput => ({ type: 'measurement', atMs, strikeAtMs: 0, offsetCents, confidence: 0.9 });

  it('follows the reading while turning, and counts the strike once for stagnation', () => {
    let state = reduceString(initialStringState(), reading(300, -6), ctx);
    state = reduceString(state, reading(600, -5), ctx);
    expect(state.strikes).toHaveLength(1);
    expect(state.peakCents).toBe(-5);
    expect(say(state).texte).toBe('Monte : il manque 5,0 c.');
  });

  it('switches direction within a strike without inventing a strike', () => {
    let state = reduceString(initialStringState(), reading(300, -4), ctx);
    state = reduceString(state, reading(600, 4), ctx);
    expect(state.direction).toBe('down');
    expect(state.strikes).toEqual([]);
  });
});

describe('stops (« Arrête »)', () => {
  it('stops when James says the peg turns freely, until restarted', () => {
    let state = reduceString(play([[0, -10]]), { type: 'pegSlipping' }, ctx);
    expect(say(state)).toEqual({
      id: 'ARRETE_CHEVILLE_LIBRE',
      texte: 'Arrête. La cheville tourne dans le vide : ne force pas. Passe à la note suivante.',
    });
    state = play([[5, -3]], ctx, state);
    expect(state.phase).toBe('stopped');
    expect(reduceString(state, { type: 'restart' }, ctx)).toEqual(initialStringState());
  });

  it('stops when the note does not move by 1 c over 20 s of strikes while turning', () => {
    const state = play([[0, -10], [7, -9.6], [14, -9.4], [21, -9.3]]);
    expect(state.stop).toBe('ARRETE_STAGNATION');
    expect(say(state).texte.startsWith('Arrête.')).toBe(true);
  });

  it('does not stop when the note moves, or before 20 s, or with too few strikes', () => {
    expect(play([[0, -10], [7, -8], [14, -6], [21, -4.5]]).stop).toBeNull();
    expect(play([[0, -10], [7, -9.9], [14, -9.8]]).stop).toBeNull();
    expect(play([[0, -10], [25, -9.9]]).stop).toBeNull();
  });

  it('stops when the note slips back down after a rise', () => {
    const state = play([[0, -12], [3, -6], [6, -8.5]]);
    expect(state.stop).toBe('ARRETE_RETOMBEE');
    expect(say(state).id).toBe('ARRETE_RETOMBEE');
  });

  it('does not call a slip what follows a request to lower', () => {
    expect(play([[0, 8], [3, 4], [6, 2]]).stop).toBeNull();
  });

  it('stops while the string is more than 30 c above the target, and lets the approach resume', () => {
    let state = play([[0, 34]]);
    expect(say(state)).toEqual({ id: 'ARRETE_TROP_HAUT', texte: 'Arrête. 34,0 c au-dessus de la cible : risque de casse. Descends doucement.' });
    expect(describeString(state, ctx).alerts.map((a) => a.niveau)).toEqual(['arret']);
    state = play([[3, 20]], ctx, state);
    expect(say(state).id).toBe('DESCENDRE');
  });

  it('asks to check the key beyond 60 c, unless James confirmed it', () => {
    const state = play([[0, -75]]);
    expect(say(state)).toEqual({ id: 'VERIFIE_TOUCHE', texte: 'Vérifie la touche : on attend la 3 (A4), l’écart est de −75,0 c.' });
    expect(say(state, { ...ctx, keyConfirmed: true }).id).toBe('MONTER');
  });

  it('ignores readings once validated, but keeps the last offset', () => {
    const done = play([[0, 0.2], [2, 0.1], [4, 0]]);
    expect(done.phase).toBe('validated');
    const after = play([[6, -3]], ctx, done);
    expect(after.phase).toBe('validated');
    expect(after.lastOffsetCents).toBe(-3);
  });
});

describe('unisons', () => {
  const beats = (pairs: readonly (readonly [number, number])[], strength = 0.8) =>
    pairs.map(([atS, beatsPerSec]) => ({ atMs: atS * 1000, beatsPerSec, strength }));

  it('reads the trend over about 1.5 s', () => {
    expect(beatTrend([])).toBe('stable');
    expect(beatTrend(beats([[0, 3]]))).toBe('stable');
    expect(beatTrend(beats([[0, 3], [1, 2.5], [2, 2]]))).toBe('ralentit');
    expect(beatTrend(beats([[0, 1], [2, 1.5]]))).toBe('accelere');
    expect(beatTrend(beats([[0, 2], [2, 2.1]]))).toBe('stable');
  });

  it('says how fast it beats and which way it goes, then that the unison is clean', () => {
    expect(unisonInstruction([], 'la 3 (A4)').id).toBe('JOUE_LA_NOTE');
    expect(unisonInstruction(beats([[0, 3], [2, 1.2]]), 'la 3 (A4)').texte).toBe('1,2 battement par seconde : ça ralentit.');
    expect(unisonInstruction(beats([[0, 0.2]]), 'la 3 (A4)').id).toBe('UNISSON_JUSTE');
    expect(unisonInstruction(beats([[0, 2]], 0.1), 'la 3 (A4)').id).toBe('UNISSON_JUSTE');
  });
});
