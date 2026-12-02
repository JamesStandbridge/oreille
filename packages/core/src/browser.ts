/**
 * Entry point for the UI: pure helpers only, without zod. Zod probes `new Function` when it
 * loads, which the CSP (default-src 'self') rightly blocks and the browser reports.
 * Types come from the main entry: `import type { … } from '@oreille/core'`.
 */
export { noteName, parseNote, KEY_MIN, KEY_MAX } from './piano/notes.ts';
export { stringsOf, stringCount, referenceString, itemLabel } from './tuning/plan.ts';
export { formatCentsAmount, formatHz, formatRate, formatSignedCents } from './instructions/format.ts';
