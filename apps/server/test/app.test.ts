import { request } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ReadingSchema, SettingsResultSchema } from '@oreille/core';
import { startApp, type App } from '../src/app.ts';

let app: App;
let dataDir: string;

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'oreille-'));
  app = await startApp({ port: 0, dataDir, now: () => 1_000 });
});
afterAll(async () => {
  await app.close();
  await rm(dataDir, { recursive: true, force: true });
});

type Reply = { status: number; headers: Record<string, string | string[] | undefined>; body: Buffer };

function call(path: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port: app.port, path, method: init.method ?? 'GET', headers: { host: `127.0.0.1:${app.port}`, ...init.headers } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
      },
    );
    req.on('error', reject);
    req.end(init.body);
  });
}

const postJson = (path: string, value: unknown) =>
  call(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) });

describe('spike server', () => {
  it('serves a valid reading with security headers', async () => {
    const reply = await call('/api/reading');
    expect(reply.status).toBe(200);
    expect(reply.headers['content-security-policy']).toContain("default-src 'self'");
    expect(reply.headers['access-control-allow-origin']).toBeUndefined();
    const reading = ReadingSchema.parse(JSON.parse(reply.body.toString()));
    expect(reading.source).toBe('test');
    expect(reading.mesure?.ecart_cents).toBe(-12);
  });

  it('refuses a foreign Host and a foreign Origin', async () => {
    expect((await call('/api/reading', { headers: { host: 'evil.example' } })).status).toBe(421);
    expect((await call('/api/reading', { headers: { origin: 'http://evil.example' } })).status).toBe(403);
  });

  it('applies settings and refuses a target that raises A4 by more than 30 c', async () => {
    const ok = SettingsResultSchema.parse(JSON.parse((await postJson('/api/settings', { note: 'do♯ 3' })).body.toString()));
    expect(ok.ok && ok.etat.note.intl).toBe('C♯4');

    const refused = await postJson('/api/settings', { a4_hz: 446 });
    expect(refused.status).toBe(422);
    expect(JSON.parse(refused.body.toString()).refus).toMatch(/au-delà de 30 c/);

    expect((await postJson('/api/settings', { a4_hz: 440 })).status).toBe(200);
  });

  it('rejects malformed settings', async () => {
    expect((await postJson('/api/settings', { tempo: 3 })).status).toBe(400);
    expect((await call('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' })).status).toBe(400);
    expect((await call('/api/settings', { method: 'POST', body: '{}' })).status).toBe(415);
  });

  it('serves the last photo with its metadata, 404 before', async () => {
    expect((await call('/api/photo')).status).toBe(404);
    await writeFile(join(dataDir, 'last-photo.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    await writeFile(join(dataDir, 'last-photo.json'), JSON.stringify({ pris_a: '2026-12-01T17:00:00.000Z', note: 'la 3 (A4)' }));
    const photo = await call('/api/photo');
    expect(photo.status).toBe(200);
    expect(photo.headers['content-type']).toBe('image/jpeg');
    expect(JSON.parse((await call('/api/photo/meta')).body.toString()).note).toBe('la 3 (A4)');
  });

  it('answers 404 on unknown routes', async () => {
    expect((await call('/nope')).status).toBe(404);
  });
});
