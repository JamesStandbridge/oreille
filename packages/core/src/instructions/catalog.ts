/**
 * Closed catalogue of instructions (ADR 0009). These are the only sentences the server can
 * say. Numbers are inserted by the server, formatted here; the coach repeats them verbatim.
 *
 * Vocabulary rule: never a direction of rotation for the key. We say « monte » or
 * « descends » (the pitch), then « relâche la cheville ». Strings are « la corde du milieu »,
 * « la latérale grave », « la latérale aiguë ». A test enforces it.
 */
import { formatCentsAmount, formatHz, formatRate, formatSignedCents } from './format.ts';

export type StringName = 'milieu' | 'laterale_grave' | 'laterale_aigue';

const STRING_LABEL: Readonly<Record<StringName, string>> = {
  milieu: 'la corde du milieu',
  laterale_grave: 'la latérale grave',
  laterale_aigue: 'la latérale aiguë',
};

export type BeatTrend = 'ralentit' | 'accelere' | 'stable';

const TREND_LABEL: Readonly<Record<BeatTrend, string>> = {
  ralentit: 'ça ralentit',
  accelere: 'ça accélère',
  stable: 'ça ne change pas',
};

/** Builders, one per instruction id. The parameter type of each is part of the contract. */
export const CATALOG = {
  // — Measurement —
  JOUE_LA_NOTE: (p: { note: string }) => `Joue ${p.note}.`,
  MESURE_INSTABLE: () => 'Mesure instable, rejoue la note.',

  // — Tuning one string —
  MONTER: (p: { cents: number }) => `Monte : il manque ${formatCentsAmount(p.cents)}.`,
  MONTER_DOUCEMENT: (p: { cents: number }) => `Monte tout doucement : il manque ${formatCentsAmount(p.cents)}.`,
  DESCENDRE: (p: { cents: number }) => `Descends : ${formatCentsAmount(p.cents)} de trop.`,
  DESCENDRE_DOUCEMENT: (p: { cents: number }) => `Descends tout doucement : ${formatCentsAmount(p.cents)} de trop.`,
  RELACHE_CHEVILLE: () => 'Juste. Relâche la cheville, puis frappe fort.',
  FRAPPE_FORT: (p: { remaining: number }) =>
    p.remaining > 1 ? `Frappe fort encore ${p.remaining} fois.` : 'Frappe fort encore une fois.',
  CORDE_VALIDEE: (p: { next: string }) => `Corde validée. Suivante : ${p.next}.`,
  NOTE_TERMINEE: () => 'Toutes les cordes sont faites.',
  PASSAGE_TERMINE: (p: { next: string }) => `Passage terminé. On passe à ${p.next}.`,

  // — Mutes and unisons —
  ISOLE_CORDE: (p: { corde: StringName }) => `Place les sourdines : seule ${STRING_LABEL[p.corde]} doit sonner.`,
  ECOUTE_ENSEMBLE: (p: { corde: StringName }) =>
    `Libère la corde du milieu : écoute ${STRING_LABEL[p.corde]} avec elle.`,
  BATTEMENTS: (p: { perSec: number; trend: BeatTrend }) =>
    `${formatRate(p.perSec)} battement${p.perSec >= 2 ? 's' : ''} par seconde : ${TREND_LABEL[p.trend]}.`,
  UNISSON_JUSTE: () => 'Plus de battement : unisson juste. Relâche la cheville.',

  // — Steps —
  PROFIL_DU_PIANO: () => 'Renseigne le profil du piano : touches, cordes, sourdines.',
  JOUE_LA_3: (p: { remaining: number }) =>
    `Joue le la 3 (A4), bien fort${p.remaining > 1 ? ` : encore ${p.remaining} fois` : ' : une dernière fois'}.`,
  HAUTEUR_DU_JOUR: (p: { hz: number; cents: number }) =>
    `Hauteur du jour : la 3 à ${formatHz(p.hz)} (${formatSignedCents(p.cents)}).`,
  MESURE_INHARMONICITE: (p: { note: string }) => `Étouffe les autres cordes et joue ${p.note} seule, bien fort.`,

  // — Stops (« Arrête ») —
  ARRETE_CHEVILLE_LIBRE: () => 'Arrête. La cheville tourne dans le vide : ne force pas. Passe à la note suivante.',
  ARRETE_STAGNATION: () => 'Arrête. La note ne bouge plus : vérifie que la clé est sur la bonne cheville.',
  ARRETE_RETOMBEE: () => 'Arrête. La note redescend toute seule : la cheville glisse. Ne force pas.',
  ARRETE_TROP_HAUT: (p: { cents: number }) =>
    `Arrête. ${formatCentsAmount(p.cents)} au-dessus de la cible : risque de casse. Descends doucement.`,

  // — Alerts —
  VERIFIE_TOUCHE: (p: { note: string; cents: number }) =>
    `Vérifie la touche : on attend ${p.note}, l’écart est de ${formatSignedCents(p.cents)}.`,
  SATURATION: () => 'Son saturé : éloigne le Mac ou joue moins fort.',
  PAS_DE_SIGNAL: () => 'Je n’entends rien : vérifie le micro.',
  SIGNAL_TEST: () => 'Signal de test actif : ce n’est pas ton piano.',
  MICRO_FILTRE: () => 'Le micro filtre le son : règle le mode micro de macOS sur « Standard ».',
} as const;

export type InstructionId = keyof typeof CATALOG;
export type InstructionParams<I extends InstructionId> = Parameters<(typeof CATALOG)[I]>[0];

export type RenderedInstruction = { readonly id: InstructionId; readonly texte: string };

/** Ids whose sentence starts with « Arrête. ». */
export const STOP_IDS = ['ARRETE_CHEVILLE_LIBRE', 'ARRETE_STAGNATION', 'ARRETE_RETOMBEE', 'ARRETE_TROP_HAUT'] as const;
export type StopId = (typeof STOP_IDS)[number];

export function render<I extends InstructionId>(
  id: I,
  ...params: InstructionParams<I> extends undefined ? [] : [InstructionParams<I>]
): RenderedInstruction {
  const build = CATALOG[id] as (p?: unknown) => string;
  return { id, texte: build(params[0]) };
}
