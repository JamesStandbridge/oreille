/**
 * Contract shared by the HTTP API, the UI and the MCP tools (ADR 0011).
 * Keys are French without accents, because they are read by the coach and by James.
 */
import { z } from 'zod';
import { KEY_MAX, KEY_MIN } from './piano/notes.ts';

export const SOURCES = ['micro', 'test'] as const;
export const PASSES = ['remontee', 'finition', 'unissons'] as const;
export const STRINGS = ['milieu', 'laterale_grave', 'laterale_aigue', 'ensemble'] as const;
export const ALERT_LEVELS = ['arret', 'alerte', 'info'] as const;

export const KeySchema = z.number().int().min(KEY_MIN).max(KEY_MAX);
export const StepSchema = z.number().int().min(0).max(4);

export const InstructionSchema = z.object({
  id: z.string().regex(/^[A-Z][A-Z0-9_]*$/),
  texte: z.string().min(1),
});

export const AlertSchema = z.object({
  id: z.string().regex(/^[A-Z][A-Z0-9_]*$/),
  niveau: z.enum(ALERT_LEVELS),
  texte: z.string().min(1),
});

export const MeasurementSchema = z.object({
  hz: z.number().positive(),
  ecart_cents: z.number(),
  confiance: z.number().min(0).max(1),
  battements_s: z.number().nonnegative().nullable(),
  age_ms: z.number().int().nonnegative(),
});

/** Response of GET /api/reading and of the `lire_mesure` tool. */
export const ReadingSchema = z.object({
  source: z.enum(SOURCES),
  etape: StepSchema,
  passage: z.enum(PASSES).nullable(),
  note: z.object({
    fr: z.string(),
    intl: z.string(),
    touche: KeySchema,
    cordes: z.number().int().min(1).max(3),
    corde: z.enum(STRINGS),
  }),
  cible: z.object({
    a4_hz: z.number().positive(),
    note_hz: z.number().positive(),
    partiel_ref: z.number().int().min(1).max(16),
  }),
  mesure: MeasurementSchema.nullable(),
  consigne: InstructionSchema,
  alertes: z.array(AlertSchema),
});

/** Body of POST /api/settings and input of the `regler` tool. All fields optional. */
export const SettingsShape = {
  note: z
    .union([KeySchema, z.string().min(1)])
    .optional()
    .describe('Touche 1–88, ou nom : « la 3 », « do♯ 3 », « A4 », « C#4 ».'),
  a4_hz: z.number().min(400).max(480).optional().describe('Hauteur du la 3 (A4) visée, en Hz.'),
  etape: StepSchema.optional().describe('Étape 0 à 4.'),
  passage: z.enum(PASSES).optional(),
  corde: z.enum(STRINGS).optional(),
};
export const SettingsSchema = z.object(SettingsShape).strict();

export const SettingsResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), etat: ReadingSchema }),
  z.object({ ok: z.literal(false), refus: z.string().min(1) }),
]);

/** Response of GET /api/photo/meta. The JPEG itself is GET /api/photo. */
export const PhotoMetaSchema = z.object({
  pris_a: z.iso.datetime(),
  note: z.string().nullable(),
});

export type Reading = z.infer<typeof ReadingSchema>;
export type Settings = z.infer<typeof SettingsSchema>;
export type SettingsResult = z.infer<typeof SettingsResultSchema>;
export type PhotoMeta = z.infer<typeof PhotoMetaSchema>;
export type Source = (typeof SOURCES)[number];
export type Pass = (typeof PASSES)[number];
export type StringRole = (typeof STRINGS)[number];
