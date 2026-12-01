/**
 * SPIKE ONLY (step 3 of SCOPE §12): a fixed fake state so the MCP chain can be validated
 * before any DSP exists. Replaced by the real session once core is done.
 */
import { centsBetween, equalTemperedHz, noteName, parseNote, type Reading, type Settings, type SettingsResult } from '@oreille/core';

const MEASURED_A4_CENTS = -12;
const MAX_RAISE_CENTS = 30;

type FakeState = {
  key: number;
  a4Hz: number;
  step: Reading['etape'];
  pass: Reading['passage'];
  string: Reading['note']['corde'];
};

function stringsForKey(key: number): number {
  if (key < 12) return 1;
  return key < 30 ? 2 : 3;
}

export class FakeSession {
  #state: FakeState = { key: 49, a4Hz: 440, step: 1, pass: null, string: 'milieu' };
  readonly #startedAt: number;

  constructor(now: number) {
    this.#startedAt = now;
  }

  reading(now: number): Reading {
    const { key, a4Hz, step, pass, string } = this.#state;
    const targetHz = equalTemperedHz(key, a4Hz);
    const measuredHz = equalTemperedHz(key, 440) * 2 ** (MEASURED_A4_CENTS / 1200);
    const offsetCents = Math.round(centsBetween(measuredHz, targetHz) * 10) / 10;
    const names = noteName(key);
    return {
      source: 'test',
      etape: step,
      passage: pass,
      note: { fr: names.fr, intl: names.intl, touche: key, cordes: stringsForKey(key), corde: string },
      cible: { a4_hz: a4Hz, note_hz: Math.round(targetHz * 100) / 100, partiel_ref: 1 },
      mesure: {
        hz: Math.round(measuredHz * 100) / 100,
        ecart_cents: offsetCents,
        confiance: 0.92,
        battements_s: null,
        age_ms: (now - this.#startedAt) % 3000,
      },
      consigne: { id: 'SPIKE', texte: `État factice du spike : écart ${offsetCents.toFixed(1).replace('.', ',')} c.` },
      alertes: [{ id: 'SIGNAL_TEST', niveau: 'info', texte: 'Signal de test actif : ce n’est pas ton piano.' }],
    };
  }

  apply(settings: Settings, now: number): SettingsResult {
    const next = { ...this.#state };

    if (settings.note !== undefined) {
      const key = typeof settings.note === 'number' ? settings.note : parseNote(settings.note);
      if (key === null) return { ok: false, refus: `Note inconnue : « ${settings.note} ».` };
      next.key = key;
    }
    if (settings.a4_hz !== undefined) {
      const raiseCents = centsBetween(settings.a4_hz, 440) - MEASURED_A4_CENTS;
      if (raiseCents > MAX_RAISE_CENTS) {
        return {
          ok: false,
          refus: `Cible refusée : elle ferait remonter le la 3 de ${raiseCents.toFixed(1).replace('.', ',')} c, au-delà de ${MAX_RAISE_CENTS} c.`,
        };
      }
      next.a4Hz = settings.a4_hz;
    }
    if (settings.etape !== undefined) next.step = settings.etape;
    if (settings.passage !== undefined) next.pass = settings.passage;
    if (settings.corde !== undefined) next.string = settings.corde;

    if (stringsForKey(next.key) === 1 && next.string !== 'milieu') {
      return { ok: false, refus: `${noteName(next.key).label} n’a qu’une corde.` };
    }

    this.#state = next;
    return { ok: true, etat: this.reading(now) };
  }
}
