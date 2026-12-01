import { describe, expect, it } from 'vitest';
import { ReadingSchema, SettingsSchema, type Reading } from '../src/api.ts';

const reading: Reading = {
  source: 'test',
  etape: 1,
  passage: null,
  note: { fr: 'la 3', intl: 'A4', touche: 49, cordes: 3, corde: 'milieu' },
  cible: { a4_hz: 440, note_hz: 440, partiel_ref: 1 },
  mesure: { hz: 436.97, ecart_cents: -12, confiance: 0.9, battements_s: null, age_ms: 120 },
  consigne: { id: 'MONTER', texte: 'Monte.' },
  alertes: [{ id: 'SIGNAL_TEST', niveau: 'info', texte: 'Signal de test actif.' }],
};

describe('ReadingSchema', () => {
  it('accepts a complete reading', () => {
    expect(ReadingSchema.parse(reading)).toEqual(reading);
  });

  it('accepts a null measurement', () => {
    expect(ReadingSchema.safeParse({ ...reading, mesure: null }).success).toBe(true);
  });

  it('rejects an out-of-range key and a lowercase instruction id', () => {
    expect(ReadingSchema.safeParse({ ...reading, note: { ...reading.note, touche: 89 } }).success).toBe(false);
    expect(ReadingSchema.safeParse({ ...reading, consigne: { id: 'monter', texte: 'x' } }).success).toBe(false);
  });
});

describe('SettingsSchema', () => {
  it('accepts a key number or a note name', () => {
    expect(SettingsSchema.parse({ note: 49 })).toEqual({ note: 49 });
    expect(SettingsSchema.parse({ note: 'do♯ 3' })).toEqual({ note: 'do♯ 3' });
  });

  it('rejects unknown fields and absurd pitch', () => {
    expect(SettingsSchema.safeParse({ tempo: 1 }).success).toBe(false);
    expect(SettingsSchema.safeParse({ a4_hz: 500 }).success).toBe(false);
  });
});
