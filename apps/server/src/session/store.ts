/**
 * Atomic JSON persistence (ADR 0010): write a temporary file, fsync, rename over the
 * session, fsync the directory. A crash at any point leaves either the old or the new file.
 */
import { mkdir, open, readFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { newSession, SessionSchema, type Session } from './schema.ts';

export const SESSION_FILE = 'session.json';
const DEBOUNCE_MS = 250;

export async function writeFileAtomic(dir: string, name: string, data: string | Uint8Array): Promise<void> {
  await mkdir(dir, { recursive: true });
  const target = join(dir, name);
  const temporary = `${target}.tmp`;
  const file = await open(temporary, 'w');
  try {
    await file.writeFile(data);
    await file.sync();
  } finally {
    await file.close();
  }
  await rename(temporary, target);
  const directory = await open(dir, 'r');
  try {
    await directory.sync();
  } finally {
    await directory.close();
  }
}

export type LoadResult = { readonly session: Session; readonly recovered: boolean; readonly problem: string | null };

/** Reads the session, or starts a new one when there is none or it cannot be trusted. */
export async function loadSession(dir: string, now: number): Promise<LoadResult> {
  let raw: string;
  try {
    raw = await readFile(join(dir, SESSION_FILE), 'utf8');
  } catch {
    return { session: newSession(now), recovered: false, problem: null };
  }
  try {
    const parsed = SessionSchema.safeParse(JSON.parse(raw));
    if (parsed.success) return { session: parsed.data, recovered: true, problem: null };
    return { session: newSession(now), recovered: false, problem: 'session illisible (schéma), nouvelle session' };
  } catch {
    return { session: newSession(now), recovered: false, problem: 'session illisible (JSON), nouvelle session' };
  }
}

/** Debounced writer: bursts of changes cost one write; `flush` writes now. Writes never overlap. */
export class SessionWriter {
  readonly #dir: string;
  #pending: Session | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #chain: Promise<void> = Promise.resolve();

  constructor(dir: string) {
    this.#dir = dir;
  }

  save(session: Session, urgent = false): void {
    this.#pending = session;
    if (urgent) {
      void this.flush();
      return;
    }
    this.#timer ??= setTimeout(() => void this.flush(), DEBOUNCE_MS);
  }

  flush(): Promise<void> {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    const session = this.#pending;
    this.#pending = null;
    if (session !== null) {
      this.#chain = this.#chain
        .then(() => writeFileAtomic(this.#dir, SESSION_FILE, `${JSON.stringify(session, null, 2)}\n`))
        .catch((error: unknown) => {
          process.stderr.write(`oreille: écriture de la session impossible : ${String(error)}\n`);
        });
    }
    return this.#chain;
  }
}
