import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as browser from '../src/browser.ts';

describe('browser entry', () => {
  it('exposes the pure helpers the UI needs', () => {
    expect(browser.noteName(49).label).toBe('la 3 (A4)');
    expect(browser.formatSignedCents(-12)).toBe('−12,0 c');
    expect(Object.keys(browser).sort()).toEqual(
      ['KEY_MAX', 'KEY_MIN', 'formatCentsAmount', 'formatHz', 'formatRate', 'formatSignedCents', 'itemLabel', 'noteName', 'parseNote', 'referenceString', 'stringCount', 'stringsOf'].sort(),
    );
  });

  it('never pulls zod into the page (its `new Function` probe trips the CSP)', () => {
    const src = (file: string) => readFileSync(join(import.meta.dirname, '../src', file), 'utf8');
    for (const file of ['browser.ts', 'piano/notes.ts', 'tuning/plan.ts', 'instructions/format.ts']) {
      expect(src(file)).not.toMatch(/from 'zod'|api\.ts/);
    }
  });
});
