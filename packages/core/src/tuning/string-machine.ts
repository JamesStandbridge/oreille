/**
 * State machine of one string (ADR 0009):
 *   approach → in tolerance → « relâche la cheville » → strong check strikes → validated,
 *   or back to approach when a check strike falls outside the tolerance.
 * Stops (« Arrête ») pre-empt everything. Pure: time comes from the measurements.
 */
import { render, type RenderedInstruction, type StopId } from '../instructions/catalog.ts';

export type StringPhase = 'approach' | 'release' | 'check' | 'validated' | 'stopped';
export type StickyStop = Exclude<StopId, 'ARRETE_TROP_HAUT'>;

export type StringContext = {
  readonly toleranceCents: number;
  /** Over-tension aimed for, in cents above the target (pass 1 when raising), else 0. */
  readonly aimCents: number;
  readonly minConfidence: number;
  readonly checksRequired: number;
  /** « do♯ 3 (C♯4) », and the next string to tune, or null at the end. */
  readonly noteLabel: string;
  readonly nextLabel: string | null;
  /** James confirmed the key despite a large offset (« C'est la bonne touche »). */
  readonly keyConfirmed: boolean;
};

export type StrikeSample = { readonly atMs: number; readonly offsetCents: number };

export type StringState = {
  readonly phase: StringPhase;
  readonly stop: StickyStop | null;
  readonly direction: 'up' | 'down' | null;
  /** Highest offset since « monte » was last asked, to notice a string that slips back. */
  readonly peakCents: number | null;
  /** First confident reading of each strike while turning, for the stagnation rule. */
  readonly strikes: readonly StrikeSample[];
  readonly lastStrikeAtMs: number | null;
  readonly lastOffsetCents: number | null;
  readonly checksPassed: number;
};

export type StringInput =
  | {
      readonly type: 'measurement';
      readonly atMs: number;
      readonly strikeAtMs: number;
      readonly offsetCents: number;
      readonly confidence: number;
    }
  | { readonly type: 'pegSlipping' }
  | { readonly type: 'restart' };

export type AlertLevel = 'arret' | 'alerte' | 'info';
export type StringAlert = RenderedInstruction & { readonly niveau: AlertLevel };

export const STAGNATION_WINDOW_MS = 20_000;
export const STAGNATION_RANGE_CENTS = 1;
export const STAGNATION_MIN_STRIKES = 3;
export const RELAPSE_CENTS = 2;
export const TOO_HIGH_CENTS = 30;
export const WRONG_KEY_CENTS = 60;
/** Below this many tolerances from the aim, ask to turn « tout doucement ». */
const GENTLE_FACTOR = 3;

export function initialStringState(): StringState {
  return {
    phase: 'approach',
    stop: null,
    direction: null,
    peakCents: null,
    strikes: [],
    lastStrikeAtMs: null,
    lastOffsetCents: null,
    checksPassed: 0,
  };
}

/** Index of the last strike at least STAGNATION_WINDOW_MS old: where the window starts. */
function anchorIndex(strikes: readonly StrikeSample[], nowMs: number): number {
  let anchor = -1;
  strikes.forEach((s, i) => {
    if (s.atMs <= nowMs - STAGNATION_WINDOW_MS) anchor = i;
  });
  return anchor;
}

/** Less than 1 c of change over 20 s of strikes, while being asked to turn. */
function stagnates(strikes: readonly StrikeSample[], nowMs: number): boolean {
  const anchor = anchorIndex(strikes, nowMs);
  if (anchor < 0) return false;
  const window = strikes.slice(anchor);
  if (window.length < STAGNATION_MIN_STRIKES) return false;
  const values = window.map((s) => s.offsetCents);
  return Math.max(...values) - Math.min(...values) < STAGNATION_RANGE_CENTS;
}

function approach(state: StringState, offset: number, atMs: number, newStrike: boolean, ctx: StringContext): StringState {
  const error = offset - ctx.aimCents;
  if (Math.abs(error) <= ctx.toleranceCents) {
    return { ...state, phase: 'release', direction: null, peakCents: null, strikes: [], checksPassed: 0 };
  }
  const direction = error < 0 ? 'up' : 'down';
  if (direction !== state.direction) {
    // A new direction starts a new turning episode.
    const strikes = newStrike ? [{ atMs, offsetCents: offset }] : [];
    return { ...state, phase: 'approach', direction, peakCents: direction === 'up' ? offset : null, strikes, checksPassed: 0 };
  }

  // While going up, peakCents is always set: the episode started with it.
  const peak = state.peakCents as number;
  if (direction === 'up' && offset < peak - RELAPSE_CENTS) {
    return { ...state, phase: 'stopped', stop: 'ARRETE_RETOMBEE' };
  }
  const peakCents = direction === 'up' ? Math.max(peak, offset) : null;
  if (!newStrike) return { ...state, peakCents };
  const all = [...state.strikes, { atMs, offsetCents: offset }];
  if (stagnates(all, atMs)) return { ...state, phase: 'stopped', stop: 'ARRETE_STAGNATION' };
  // Strikes before the anchor can never matter again: time only moves forward.
  return { ...state, peakCents, strikes: all.slice(Math.max(0, anchorIndex(all, atMs))) };
}

export function reduceString(state: StringState, input: StringInput, ctx: StringContext): StringState {
  if (input.type === 'restart') return initialStringState();
  if (input.type === 'pegSlipping') return { ...state, phase: 'stopped', stop: 'ARRETE_CHEVILLE_LIBRE' };
  if (input.confidence < ctx.minConfidence) return state;

  const newStrike = input.strikeAtMs !== state.lastStrikeAtMs;
  const seen = { ...state, lastStrikeAtMs: input.strikeAtMs, lastOffsetCents: input.offsetCents };
  const offset = input.offsetCents;

  switch (state.phase) {
    case 'stopped':
    case 'validated':
      return seen;
    case 'approach':
      return approach(seen, offset, input.strikeAtMs, newStrike, ctx);
    case 'release':
    case 'check': {
      // Only the first confident reading of each new strike counts as a check.
      if (!newStrike) return seen;
      if (Math.abs(offset - ctx.aimCents) > ctx.toleranceCents) {
        return approach({ ...seen, phase: 'approach', direction: null }, offset, input.strikeAtMs, true, ctx);
      }
      const checksPassed = state.checksPassed + 1;
      return { ...seen, phase: checksPassed >= ctx.checksRequired ? 'validated' : 'check', checksPassed };
    }
  }
}

/** What to say now, and the alerts to show, for the state of the string. */
export function describeString(state: StringState, ctx: StringContext): { instruction: RenderedInstruction; alerts: StringAlert[] } {
  const alerts: StringAlert[] = [];
  const offset = state.lastOffsetCents;
  const tooHigh = offset !== null && offset > TOO_HIGH_CENTS;
  const wrongKey = offset !== null && Math.abs(offset) > WRONG_KEY_CENTS && !ctx.keyConfirmed;

  if (state.stop !== null) alerts.push({ ...render(state.stop), niveau: 'arret' });
  if (tooHigh) alerts.push({ ...render('ARRETE_TROP_HAUT', { cents: offset }), niveau: 'arret' });
  if (wrongKey) alerts.push({ ...render('VERIFIE_TOUCHE', { note: ctx.noteLabel, cents: offset }), niveau: 'alerte' });

  const first = alerts[0];
  if (first !== undefined) return { instruction: { id: first.id, texte: first.texte }, alerts };

  switch (state.phase) {
    case 'validated':
      return {
        instruction: ctx.nextLabel === null ? render('NOTE_TERMINEE') : render('CORDE_VALIDEE', { next: ctx.nextLabel }),
        alerts,
      };
    case 'release':
      return { instruction: render('RELACHE_CHEVILLE'), alerts };
    case 'check':
      return { instruction: render('FRAPPE_FORT', { remaining: ctx.checksRequired - state.checksPassed }), alerts };
    default: {
      if (offset === null) return { instruction: render('JOUE_LA_NOTE', { note: ctx.noteLabel }), alerts };
      const error = offset - ctx.aimCents;
      const gentle = Math.abs(error) < GENTLE_FACTOR * ctx.toleranceCents;
      const cents = Math.abs(error);
      if (error < 0) return { instruction: render(gentle ? 'MONTER_DOUCEMENT' : 'MONTER', { cents }), alerts };
      return { instruction: render(gentle ? 'DESCENDRE_DOUCEMENT' : 'DESCENDRE', { cents }), alerts };
    }
  }
}
