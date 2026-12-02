import { describe, expect, it } from 'vitest';
import {
  createTestSignal,
  defaultProfile,
  equalTemperedHz,
  inharmonicityAt,
  defaultBModel,
  ReadingSchema,
  synthesizeStrike,
  type SynthString,
} from '@oreille/core';
import { Engine } from '../src/engine/engine.ts';
import { newSession, type Session } from '../src/session/schema.ts';

const SR = 48_000;
const FRAME = 1024;

/** An engine whose clock follows the audio it is fed. */
function harness(session: Session = newSession(0)) {
  let samples = 0;
  const writes: { session: Session; urgent: boolean }[] = [];
  const clock = { offsetMs: 0 };
  const engine = new Engine({
    session,
    now: () => 1_000_000 + (samples / SR) * 1000 + clock.offsetMs,
    persist: (s, urgent) => writes.push({ session: s, urgent }),
  });
  const feed = (signal: Float32Array, source: 'micro' | 'test' = 'micro') => {
    for (let i = 0; i + FRAME <= signal.length; i += FRAME) {
      samples += FRAME;
      engine.pushFrame(signal.subarray(i, i + FRAME), source);
    }
  };
  const silence = (seconds: number) => feed(new Float32Array(Math.round(seconds * SR)));
  /** One strike of the given strings, rung for `seconds`, after 0.3 s of silence. */
  const strike = (strings: SynthString[], seconds = 2.2, seed = 1) => {
    silence(0.3);
    feed(synthesizeStrike({ strings, sampleRate: SR, durationS: seconds, seed, snrDb: 30, highPassHz: 100 }));
  };
  return { engine, feed, silence, strike, writes, clock };
}

const say = (engine: Engine) => engine.reading().consigne;

/** A string of `key` at `cents` from today's target (stretch included). */
function stringAt(engine: Engine, key: number, cents: number): SynthString {
  const b = inharmonicityAt(defaultBModel(28), key);
  const firstPartial = engine.reading().cible.note_hz;
  return { f0Hz: (firstPartial / Math.sqrt(1 + b)) * 2 ** (cents / 1200), b };
}

describe('steps 0 to 3 with the test signal (acceptance)', () => {
  it('profile, la 3 at −12 c, today’s pitch 440 Hz, then step 4', () => {
    const { engine, feed } = harness();
    expect(say(engine).id).toBe('PROFIL_DU_PIANO');
    expect(engine.command({ type: 'setProfile', profile: { ...defaultProfile(), keyCount: 85 } })).toEqual({ ok: true });
    expect(engine.command({ type: 'setSource', source: 'test' })).toEqual({ ok: true });
    expect(say(engine)).toEqual({ id: 'JOUE_LA_3', texte: 'Joue le la 3 (A4), bien fort : encore 3 fois.' });

    const signal = createTestSignal({ sampleRate: SR });
    feed(signal.next(10 * SR), 'test');

    const state = engine.uiState();
    expect(state.reading.etape).toBe(2);
    expect(Math.abs((state.a4.measuredCents ?? 0) + 12)).toBeLessThan(0.3);
    expect(state.a4.proposal).toMatchObject({ hz: 440, rule: 'standard' });
    const reading = ReadingSchema.parse(engine.reading());
    expect(reading.source).toBe('test');
    expect(reading.consigne.texte).toBe('Hauteur du jour : la 3 à 440,00 Hz (0,0 c).');
    expect(reading.alertes.map((a) => a.id)).toContain('SIGNAL_TEST');
    expect(Math.abs((reading.mesure?.ecart_cents ?? 0) + 12)).toBeLessThan(0.3);

    expect(engine.regler({ a4_hz: 446 })).toEqual({ ok: false, refus: 'Cible refusée : elle ferait remonter le la 3 de 35,4 c, au-delà de 30 c.' });
    expect(engine.command({ type: 'acceptDayPitch' })).toEqual({ ok: true });
    expect(engine.reading().etape).toBe(3);
    expect(say(engine)).toEqual({ id: 'MESURE_INHARMONICITE', texte: 'Étouffe les autres cordes et joue la 0 (A1) seule, bien fort.' });
    expect(engine.command({ type: 'skip' })).toEqual({ ok: true });
    expect(engine.reading()).toMatchObject({ etape: 4, passage: 'remontee', note: { intl: 'A0', corde: 'milieu' } });
    expect(engine.uiState().curves).toEqual({ b: 'default', stretch: 'measured' });
  });
});

/** A session at step 4, la 3 at 440, ready to tune. */
function tuning(patch: Partial<Session> = {}) {
  const session: Session = {
    ...newSession(0),
    step: 4,
    a4: { strikesCents: [-12, -12, -12], measuredCents: -12, targetHz: 440 },
    ...patch,
  };
  return harness(session);
}

describe('step 4: one string', () => {
  it('raises with over-tension, releases, checks twice, validates, moves on', () => {
    const { engine, strike, writes } = tuning();
    expect(engine.regler({ note: 'la 3' }).ok).toBe(true);
    expect(engine.reading().note).toMatchObject({ touche: 49, corde: 'milieu' });
    expect(say(engine).texte).toBe('Joue la 3 (A4), corde du milieu.');
    expect(engine.reading().alertes.map((a) => a.id)).toContain('ISOLE_CORDE');

    strike([stringAt(engine, 49, -20)]);
    // −20 c: aim 25 % of 20 = 5 c above → 25 c to go.
    expect(say(engine).id).toBe('MONTER');
    expect(Number(say(engine).texte.match(/(\d+),(\d) c/)?.slice(1).join('.'))).toBeCloseTo(25, 0);

    strike([stringAt(engine, 49, 4)], 2.2, 2);
    expect(say(engine).id).toBe('RELACHE_CHEVILLE');
    strike([stringAt(engine, 49, 5)], 2.2, 3);
    expect(say(engine)).toEqual({ id: 'FRAPPE_FORT', texte: 'Frappe fort encore une fois.' });
    strike([stringAt(engine, 49, 5.5)], 2.2, 4);

    expect(say(engine)).toEqual({ id: 'CORDE_VALIDEE', texte: 'Corde validée. Suivante : la 3 (A4), latérale grave.' });
    expect(engine.reading().note).toMatchObject({ touche: 49, corde: 'laterale_grave' });
    expect(engine.session.done).toContain('remontee:49:milieu:single');
    expect(writes.some((w) => w.urgent && w.session.done.includes('remontee:49:milieu:single'))).toBe(true);
  });

  it('says « Arrête » when the peg turns freely, and when the string is far too high', () => {
    const { engine, strike } = tuning();
    engine.regler({ note: 49 });
    strike([stringAt(engine, 49, 35)]);
    expect(say(engine).id).toBe('ARRETE_TROP_HAUT');
    expect(engine.reading().alertes[0]).toMatchObject({ id: 'ARRETE_TROP_HAUT', niveau: 'arret' });

    engine.command({ type: 'pegSlipping' });
    expect(say(engine).texte.startsWith('Arrête. La cheville tourne dans le vide')).toBe(true);
    engine.command({ type: 'restartString' });
    expect(say(engine).id).toBe('JOUE_LA_NOTE');
  });

  it('asks to check the key far off, until James confirms it', () => {
    const { engine, strike } = tuning();
    engine.regler({ note: 49 });
    strike([stringAt(engine, 49, -80)]);
    expect(say(engine).id).toBe('VERIFIE_TOUCHE');
    engine.command({ type: 'confirmKey' });
    expect(say(engine).id).toBe('MONTER');
  });

  it('refuses what makes no sense, with a reason', () => {
    const { engine } = tuning({ step: 1, a4: { strikesCents: [], measuredCents: null, targetHz: null } });
    expect(engine.regler({ a4_hz: 440 })).toMatchObject({ ok: false, refus: expect.stringMatching(/la 3/) });
    expect(engine.regler({ etape: 4 })).toMatchObject({ ok: false });
    expect(engine.regler({ note: 'do 3' })).toMatchObject({ ok: false, refus: 'Le choix de la note se fait à l’étape 4.' });
    const { engine: ready } = tuning({ profile: { ...defaultProfile(), keyCount: 85 } });
    expect(ready.regler({ note: 'C8' })).toMatchObject({ ok: false, refus: 'Ce piano n’a que 85 touches.' });
    expect(ready.regler({ note: 'H9' })).toMatchObject({ ok: false, refus: 'Note inconnue : « H9 ».' });
    expect(ready.regler({ note: 1, corde: 'laterale_aigue' })).toMatchObject({ ok: false });
  });
});

describe('step 4: unisons', () => {
  it('brings the side string to the measured middle, then listens to both until the beats vanish', () => {
    const middleHz = 441.2;
    const { engine, strike } = tuning({ pass: 'unissons', referenceHz: { '49': middleHz * Math.sqrt(1 + 4e-4) } });
    engine.regler({ note: 49, corde: 'laterale_grave' });
    expect(engine.uiState().mode).toBe('match');
    // The target of the side string is the middle string as measured, not the theory.
    // For la 3 the reference partial is the first: the target is the middle string's reading.
    expect(engine.reading().cible.note_hz).toBeCloseTo(middleHz * Math.sqrt(1 + 4e-4), 1);

    const b = inharmonicityAt(defaultBModel(28), 49);
    strike([{ f0Hz: middleHz * 2 ** (6 / 1200), b }]);
    expect(say(engine).id).toBe('DESCENDRE');
  });

  it('counts beats together and validates a clean unison', () => {
    const { engine, feed, silence } = tuning({ pass: 'unissons', referenceHz: { '49': 440 * Math.sqrt(1 + 4e-4) } });
    engine.regler({ note: 49, corde: 'laterale_grave' });
    engine.command({ type: 'skip' }); // to « together »
    expect(engine.uiState().mode).toBe('together');
    expect(engine.reading().note.corde).toBe('ensemble');
    expect(say(engine)).toEqual({ id: 'ECOUTE_ENSEMBLE', texte: 'Libère la corde du milieu : écoute la latérale grave avec elle.' });

    const b = inharmonicityAt(defaultBModel(28), 49);
    silence(0.3);
    feed(synthesizeStrike({ strings: [{ f0Hz: 440, b }, { f0Hz: 440 * 2 ** (8 / 1200), b, gain: 0.8 }], sampleRate: SR, durationS: 5, seed: 3, snrDb: 30, sustain: 4 }));
    expect(say(engine).id).toBe('BATTEMENTS');
    expect(engine.reading().mesure?.battements_s).toBeGreaterThan(1.5);

    silence(0.3);
    feed(synthesizeStrike({ strings: [{ f0Hz: 440, b }, { f0Hz: 440, b, gain: 0.8 }], sampleRate: SR, durationS: 5, seed: 4, snrDb: 30, sustain: 4 }));
    expect(engine.session.done).toContain('unissons:49:laterale_grave:together');
  });
});

describe('alerts and views', () => {
  it('warns when no audio arrives, and on saturation', () => {
    const { engine, feed, clock } = tuning();
    expect(engine.reading().alertes.map((a) => a.id)).toContain('PAS_DE_SIGNAL');
    feed(new Float32Array(FRAME).fill(1));
    expect(engine.reading().alertes.map((a) => a.id)).toEqual(expect.arrayContaining(['SATURATION']));
    expect(engine.reading().alertes.map((a) => a.id)).not.toContain('PAS_DE_SIGNAL');
    clock.offsetMs += 5000;
    expect(engine.reading().alertes.map((a) => a.id)).not.toContain('SATURATION');
  });

  it('relays microphone processing warnings', () => {
    const { engine } = tuning();
    engine.command({ type: 'micStatus', warnings: ['echoCancellation actif'] });
    expect(engine.reading().alertes.map((a) => a.id)).toContain('MICRO_FILTRE');
    expect(engine.uiState().micWarnings).toEqual(['echoCancellation actif']);
  });

  it('drops frames from the inactive source', () => {
    const { engine, feed } = tuning();
    feed(new Float32Array(FRAME).fill(1), 'test');
    expect(engine.uiState().level).toBeNull();
  });

  it('projects a finish time from the pace of the validations', () => {
    const t = 1_000_000;
    const { engine } = tuning({ validations: [t - 300_000, t - 200_000, t - 100_000, t] });
    const { projection } = engine.uiState();
    expect(projection.remainingItems).toBeGreaterThan(200);
    expect(Date.parse(projection.finishAt ?? '')).toBeCloseTo(t + projection.remainingItems * 100_000, -3);
  });

  it('shows the progress of the current pass on the keyboard', () => {
    const { engine } = tuning({ done: ['remontee:1:milieu:single', 'remontee:49:milieu:single'] });
    const { progress } = engine.uiState();
    expect(progress.keys[0]).toBe('done');
    expect(progress.keys[48]).toBe('partial');
    expect(progress.keys[60]).toBe('todo');
    expect(progress.doneItems).toBe(2);
  });

  it('keeps a profile coherent', () => {
    const { engine } = harness();
    expect(engine.command({ type: 'setProfile', profile: { ...defaultProfile(), firstBichordKey: 40, firstTrichordKey: 30 } })).toMatchObject({ ok: false });
  });
});
