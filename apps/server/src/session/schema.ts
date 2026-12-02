/**
 * Persisted session (ADR 0010): everything needed to resume after a kill -9. Never audio.
 */
import { z } from 'zod';
import { API_PASSES, API_STRINGS, KeySchema, ProfileSchema, SOURCES, StepSchema, defaultProfile, DEFAULT_OVERTENSION } from '@oreille/core';

export const SESSION_VERSION = 1;

export const SessionSchema = z.object({
  schemaVersion: z.literal(SESSION_VERSION),
  profile: ProfileSchema,
  step: StepSchema,
  pass: z.enum(API_PASSES),
  a4: z.object({
    strikesCents: z.array(z.number()).max(3),
    measuredCents: z.number().nullable(),
    targetHz: z.number().positive().nullable(),
  }),
  probes: z.object({ points: z.array(z.object({ key: KeySchema, b: z.number().positive() })) }),
  /** Item ids of the work plan already validated. */
  done: z.array(z.string()),
  current: z.object({ key: KeySchema, string: z.enum(API_STRINGS), mode: z.enum(['single', 'match', 'together']) }).nullable(),
  /** Measured frequency of the reference partial of each key's reference string, for unisons. */
  referenceHz: z.record(z.string().regex(/^\d+$/), z.number().positive()),
  keysConfirmed: z.array(KeySchema),
  overtension: z.object({ percent: z.number().min(0).max(50), capCents: z.number().min(0).max(15) }),
  source: z.enum(SOURCES),
  testSecondString: z.boolean(),
  /** Wall-clock times of the last validations, for the projected finish time. */
  validations: z.array(z.number()).max(50),
  updatedAt: z.iso.datetime(),
});

export type Session = z.infer<typeof SessionSchema>;

export function newSession(now: number): Session {
  return {
    schemaVersion: SESSION_VERSION,
    profile: defaultProfile(),
    step: 0,
    pass: 'remontee',
    a4: { strikesCents: [], measuredCents: null, targetHz: null },
    probes: { points: [] },
    done: [],
    current: null,
    referenceHz: {},
    keysConfirmed: [],
    overtension: { ...DEFAULT_OVERTENSION },
    source: 'micro',
    testSecondString: false,
    validations: [],
    updatedAt: new Date(now).toISOString(),
  };
}
