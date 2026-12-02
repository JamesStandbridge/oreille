/** French number formatting for instructions: decimal comma, true minus sign (U+2212). */

const MINUS = '−';

function fixed(value: number, digits: number): string {
  const rounded = Number(Math.abs(value).toFixed(digits));
  const sign = value < 0 && rounded !== 0 ? MINUS : '';
  return `${sign}${rounded.toFixed(digits).replace('.', ',')}`;
}

/** « 12,0 c » — a size, without sign. */
export function formatCentsAmount(cents: number): string {
  return `${fixed(Math.abs(cents), 1)} c`;
}

/** « −12,0 c », « +3,5 c », « 0,0 c ». */
export function formatSignedCents(cents: number): string {
  const body = fixed(cents, 1);
  return `${cents > 0 && body !== '0,0' ? '+' : ''}${body} c`;
}

/** « 436,97 Hz ». */
export function formatHz(hz: number): string {
  return `${fixed(hz, 2)} Hz`;
}

/** « 0,8 » (beats per second, one decimal). */
export function formatRate(perSec: number): string {
  return fixed(perSec, 1);
}
