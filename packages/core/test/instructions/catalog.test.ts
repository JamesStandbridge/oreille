import { describe, expect, it } from 'vitest';
import { CATALOG, render, STOP_IDS, type InstructionId, type InstructionParams } from '../../src/instructions/catalog.ts';
import { formatCentsAmount, formatHz, formatRate, formatSignedCents } from '../../src/instructions/format.ts';

/**
 * Every id with every variant of its parameters. Typed as a total record: adding an id to
 * the catalogue without samples here does not compile.
 */
const SAMPLES: { [I in InstructionId]: InstructionParams<I>[] } = {
  JOUE_LA_NOTE: [{ note: 'la −1 (A0)' }, { note: 'do♯ 3 (C♯4)' }],
  MESURE_INSTABLE: [undefined],
  MONTER: [{ cents: 12 }, { cents: 0.4 }],
  MONTER_DOUCEMENT: [{ cents: 2.3 }],
  DESCENDRE: [{ cents: 7.25 }],
  DESCENDRE_DOUCEMENT: [{ cents: 1.04 }],
  RELACHE_CHEVILLE: [undefined],
  FRAPPE_FORT: [{ remaining: 2 }, { remaining: 1 }],
  CORDE_VALIDEE: [{ next: 'la♯ 3 (A♯4)' }],
  NOTE_TERMINEE: [undefined],
  PASSAGE_TERMINE: [{ next: 'la finition' }, { next: 'les unissons' }],
  ISOLE_CORDE: [{ corde: 'milieu' }, { corde: 'laterale_grave' }, { corde: 'laterale_aigue' }],
  ECOUTE_ENSEMBLE: [{ corde: 'laterale_grave' }, { corde: 'laterale_aigue' }],
  BATTEMENTS: [
    { perSec: 0.8, trend: 'ralentit' },
    { perSec: 3.2, trend: 'accelere' },
    { perSec: 1, trend: 'stable' },
  ],
  UNISSON_JUSTE: [undefined],
  PROFIL_DU_PIANO: [undefined],
  JOUE_LA_3: [{ remaining: 3 }, { remaining: 1 }],
  HAUTEUR_DU_JOUR: [
    { hz: 440, cents: 0 },
    { hz: 434.97, cents: -20.1 },
  ],
  MESURE_INHARMONICITE: [{ note: 'la 1 (A2)' }],
  ARRETE_CHEVILLE_LIBRE: [undefined],
  ARRETE_STAGNATION: [undefined],
  ARRETE_RETOMBEE: [undefined],
  ARRETE_TROP_HAUT: [{ cents: 31.4 }],
  VERIFIE_TOUCHE: [{ note: 'mi 3 (E4)', cents: -73.2 }],
  SATURATION: [undefined],
  PAS_DE_SIGNAL: [undefined],
  SIGNAL_TEST: [undefined],
  MICRO_FILTRE: [undefined],
};

function allSentences(): { id: string; texte: string }[] {
  return (Object.keys(SAMPLES) as InstructionId[]).flatMap((id) =>
    (SAMPLES[id] as unknown[]).map((p) => ({ id, texte: (CATALOG[id] as (x: unknown) => string)(p) })),
  );
}

function normalise(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

describe('catalogue — never a direction of rotation for the key (ADR 0009)', () => {
  const FORBIDDEN = [/\bhoraire/, /\bgauche/, /\bdroite?\b/, /\bsens\b/, /aiguille d.une montre/, /tourner? vers/, /\bvisse/, /\bdevisse/];

  it('covers every id of the catalogue', () => {
    expect(Object.keys(SAMPLES).sort()).toEqual(Object.keys(CATALOG).sort());
  });

  it.each(allSentences())('$id: « $texte »', ({ texte }) => {
    const text = normalise(texte);
    for (const pattern of FORBIDDEN) expect(text).not.toMatch(pattern);
  });

  it('the patterns do catch what they must', () => {
    for (const bad of ['Tourne dans le sens horaire', 'vers la gauche', 'à droite', 'dans ce sens', 'tourner vers toi']) {
      expect(FORBIDDEN.some((p) => p.test(normalise(bad)))).toBe(true);
    }
  });
});

describe('catalogue — content', () => {
  it('starts every stop with « Arrête. » and no other sentence', () => {
    for (const { id, texte } of allSentences()) {
      expect(texte.startsWith('Arrête.'), id).toBe((STOP_IDS as readonly string[]).includes(id));
    }
  });

  it('renders numbers the French way', () => {
    expect(render('MONTER', { cents: 12 })).toEqual({ id: 'MONTER', texte: 'Monte : il manque 12,0 c.' });
    expect(render('HAUTEUR_DU_JOUR', { hz: 434.97, cents: -20.1 }).texte).toBe('Hauteur du jour : la 3 à 434,97 Hz (−20,1 c).');
    expect(render('BATTEMENTS', { perSec: 0.8, trend: 'ralentit' }).texte).toBe('0,8 battement par seconde : ça ralentit.');
    expect(render('BATTEMENTS', { perSec: 3.2, trend: 'accelere' }).texte).toBe('3,2 battements par seconde : ça accélère.');
    expect(render('MESURE_INSTABLE').texte).toBe('Mesure instable, rejoue la note.');
    expect(render('JOUE_LA_3', { remaining: 1 }).texte).toBe('Joue le la 3 (A4), bien fort : une dernière fois.');
  });

  it('ends every sentence with a full stop', () => {
    for (const { texte } of allSentences()) expect(texte).toMatch(/\.$/);
  });
});

describe('format', () => {
  it.each([
    [12, '12,0 c', '+12,0 c'],
    [-12, '12,0 c', '−12,0 c'],
    [0, '0,0 c', '0,0 c'],
    [-0.04, '0,0 c', '0,0 c'],
    [0.04, '0,0 c', '0,0 c'],
    [1.25, '1,3 c', '+1,3 c'],
  ])('%f cents → « %s » and « %s »', (cents, amount, signed) => {
    expect(formatCentsAmount(cents)).toBe(amount);
    expect(formatSignedCents(cents)).toBe(signed);
  });

  it('formats Hz and rates', () => {
    expect(formatHz(436.966)).toBe('436,97 Hz');
    expect(formatHz(-1)).toBe('−1,00 Hz');
    expect(formatRate(0.75)).toBe('0,8');
  });
});
