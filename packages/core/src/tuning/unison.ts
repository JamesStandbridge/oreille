/**
 * Unisons, second half (SCOPE §4): both strings sound together and James turns until the
 * beats vanish. The trend (« ça ralentit » / « ça accélère ») tells him whether he is going
 * the right way, without ever naming a direction of rotation.
 */
import { render, type BeatTrend, type RenderedInstruction } from '../instructions/catalog.ts';

export type BeatSample = { readonly atMs: number; readonly beatsPerSec: number; readonly strength: number };

export const UNISON_CLEAN_PER_SEC = 0.3;
export const MIN_BEAT_STRENGTH = 0.3;
const TREND_LOOKBACK_MS = 1500;
const TREND_RATIO = 0.15;

/** Compares the latest rate with one about 1.5 s older. */
export function beatTrend(samples: readonly BeatSample[]): BeatTrend {
  const latest = samples[samples.length - 1];
  if (latest === undefined) return 'stable';
  const reference = [...samples].reverse().find((s) => s.atMs <= latest.atMs - TREND_LOOKBACK_MS);
  if (reference === undefined) return 'stable';
  const ratio = latest.beatsPerSec / reference.beatsPerSec;
  if (ratio < 1 - TREND_RATIO) return 'ralentit';
  if (ratio > 1 + TREND_RATIO) return 'accelere';
  return 'stable';
}

/**
 * What to say while listening to both strings. A weak modulation, or a rate under 0.3 /s,
 * means the unison is clean.
 */
export function unisonInstruction(samples: readonly BeatSample[], noteLabel: string): RenderedInstruction {
  const latest = samples[samples.length - 1];
  if (latest === undefined) return render('JOUE_LA_NOTE', { note: noteLabel });
  if (latest.strength < MIN_BEAT_STRENGTH || latest.beatsPerSec < UNISON_CLEAN_PER_SEC) return render('UNISSON_JUSTE');
  return render('BATTEMENTS', { perSec: latest.beatsPerSec, trend: beatTrend(samples) });
}
