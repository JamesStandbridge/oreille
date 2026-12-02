/**
 * Acceptance: the session survives a kill -9 (ADR 0010). Runs the real entry point.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { defaultProfile, type UiState } from '@oreille/core';

const MAIN = join(import.meta.dirname, '../src/main.ts');
const PORT = 4471;
const BASE = `http://127.0.0.1:${PORT}`;
const children: ChildProcess[] = [];
let dataDir = '';

function start(): Promise<ChildProcess> {
  const child = spawn(process.execPath, [MAIN], {
    env: { ...process.env, OREILLE_DATA_DIR: dataDir, OREILLE_PORT: String(PORT) },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  children.push(child);
  return new Promise((resolve, reject) => {
    child.stderr?.on('data', (chunk: Buffer) => {
      if (chunk.toString().includes('Oreille : http://')) resolve(child);
    });
    child.once('exit', (code) => reject(new Error(`server exited (${code})`)));
  });
}

function killHard(child: ChildProcess): Promise<void> {
  return new Promise((resolve) => {
    child.once('exit', () => resolve());
    child.kill('SIGKILL');
  });
}

afterAll(async () => {
  for (const child of children) if (child.exitCode === null) child.kill('SIGKILL');
  if (dataDir) await rm(dataDir, { recursive: true, force: true });
});

describe('resume after kill -9', () => {
  it('finds the profile and the step again', async () => {
    dataDir = await mkdtemp(join(tmpdir(), 'oreille-crash-'));
    const first = await start();
    const profile = { ...defaultProfile(), keyCount: 85, firstTrichordKey: 31 };
    const reply = await fetch(`${BASE}/api/command`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'setProfile', profile }),
    });
    expect(reply.status).toBe(200);
    // The write is urgent but asynchronous: leave it a moment before the crash.
    await new Promise((r) => setTimeout(r, 300));
    await killHard(first);

    await start();
    const state = (await (await fetch(`${BASE}/api/state`)).json()) as UiState;
    expect(state.profile).toEqual(profile);
    expect(state.reading.etape).toBe(1);
  });
});
