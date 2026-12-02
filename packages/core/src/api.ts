/**
 * Contract shared by the HTTP API, the UI and the MCP tools (ADR 0011).
 * MCP keys are French without accents, because they are read by the coach and by James.
 */
import { z } from 'zod';
import { KEY_MAX, KEY_MIN } from './piano/notes.ts';
import type { Pass, StringRole, WorkItem, WorkMode } from './tuning/plan.ts';

export const SOURCES = ['micro', 'test'] as const;
export const API_PASSES = ['remontee', 'finition', 'unissons'] as const satisfies readonly Pass[];
export const API_STRINGS = ['milieu', 'laterale_grave', 'laterale_aigue'] as const satisfies readonly StringRole[];
/** « ensemble » : both strings of a unison sound together. */
export const READING_STRINGS = [...API_STRINGS, 'ensemble'] as const;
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
  passage: z.enum(API_PASSES).nullable(),
  note: z.object({
    fr: z.string(),
    intl: z.string(),
    touche: KeySchema,
    cordes: z.number().int().min(1).max(3),
    corde: z.enum(READING_STRINGS),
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
  passage: z.enum(API_PASSES).optional(),
  corde: z.enum(API_STRINGS).optional(),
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

export const ProfileSchema = z.object({
  keyCount: z.union([z.literal(85), z.literal(88)]),
  firstBichordKey: KeySchema,
  firstTrichordKey: KeySchema,
  lastWoundKey: KeySchema,
  mutes: z.enum(['wedges', 'strip']),
});

/** Commands sent by the UI (POST /api/command). */
export const CommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('setProfile'), profile: ProfileSchema }),
  z.object({ type: z.literal('acceptDayPitch') }),
  z.object({ type: z.literal('redoA4') }),
  z.object({ type: z.literal('pegSlipping') }),
  z.object({ type: z.literal('confirmKey') }),
  z.object({ type: z.literal('restartString') }),
  z.object({ type: z.literal('skip') }),
  z.object({ type: z.literal('select'), key: KeySchema, string: z.enum(API_STRINGS).optional() }),
  z.object({ type: z.literal('setSource'), source: z.enum(SOURCES), secondString: z.boolean().optional() }),
  z.object({
    type: z.literal('setOvertension'),
    percent: z.number().min(0).max(50),
    capCents: z.number().min(0).max(15),
  }),
  z.object({ type: z.literal('micStatus'), warnings: z.array(z.string().max(200)).max(10) }),
]);

export const CommandResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), refus: z.string().min(1) }),
]);

export type Reading = z.infer<typeof ReadingSchema>;
export type Settings = z.infer<typeof SettingsSchema>;
export type SettingsResult = z.infer<typeof SettingsResultSchema>;
export type PhotoMeta = z.infer<typeof PhotoMetaSchema>;
export type Command = z.infer<typeof CommandSchema>;
export type CommandResult = z.infer<typeof CommandResultSchema>;
export type Source = (typeof SOURCES)[number];

/** Progress of one key in the current pass, for the keyboard view. */
export type KeyProgress = 'todo' | 'partial' | 'done';

/** Full state pushed to the UI over the WebSocket (display only). */
export type UiState = {
  readonly reading: Reading;
  readonly mode: WorkMode | null;
  /** The string being tuned in step 4, or null. */
  readonly item: WorkItem | null;
  readonly tolerance: number | null;
  /** Where the tolerance band is centred, in cents from the target (over-tension in pass 1). */
  readonly aimCents: number;
  readonly level: { readonly rmsDb: number; readonly peak: number; readonly clipped: boolean } | null;
  readonly a4: {
    readonly strikesCents: readonly number[];
    readonly measuredCents: number | null;
    readonly proposal: { readonly hz: number; readonly cents: number; readonly rule: string } | null;
    readonly targetHz: number | null;
  };
  readonly probes: { readonly keys: readonly number[]; readonly done: readonly number[] };
  readonly curves: { readonly b: 'measured' | 'default'; readonly stretch: 'measured' | 'average' };
  readonly profile: z.infer<typeof ProfileSchema>;
  readonly progress: { readonly keys: readonly KeyProgress[]; readonly doneItems: number; readonly totalItems: number };
  readonly projection: { readonly finishAt: string | null; readonly remainingItems: number };
  readonly overtension: { readonly percent: number; readonly capCents: number };
  readonly photo: PhotoMeta | null;
  readonly micWarnings: readonly string[];
  readonly testSecondString: boolean;
};

/** Messages from the server on the WebSocket. */
export type ServerMessage = { readonly type: 'state'; readonly state: UiState };
/** First message from the UI on the WebSocket; then binary Float32 PCM frames. */
export type ClientHello = { readonly type: 'hello'; readonly sampleRate: number };
