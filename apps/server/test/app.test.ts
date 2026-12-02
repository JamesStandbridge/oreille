import { request } from 'node:http';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { defaultProfile, ReadingSchema, type UiState } from '@oreille/core';
import { startApp, type App } from '../src/app.ts';

let app: App;
let dataDir: string;
let uiDir: string;

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'oreille-data-'));
  uiDir = await mkdtemp(join(tmpdir(), 'oreille-ui-'));
  await writeFile(join(uiDir, 'index.html'), '<!doctype html><title>Oreille</title>');
  await writeFile(join(uiDir, 'app.js'), 'export {};');
  app = await startApp({ port: 0, dataDir, uiDir });
});
afterAll(async () => {
  await app.close();
  await rm(dataDir, { recursive: true, force: true });
  await rm(uiDir, { recursive: true, force: true });
});

type Reply = { status: number; headers: Record<string, string | string[] | undefined>; body: Buffer };

function call(path: string, init: { method?: string; headers?: Record<string, string>; body?: string | Buffer } = {}): Promise<Reply> {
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

const json = (reply: Reply) => JSON.parse(reply.body.toString()) as Record<string, unknown>;
const post = (path: string, value: unknown) =>
  call(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) });

describe('API', () => {
  it('serves a valid reading with the security headers and no CORS', async () => {
    const reply = await call('/api/reading');
    expect(reply.status).toBe(200);
    expect(reply.headers['content-security-policy']).toContain("default-src 'self'");
    expect(reply.headers['x-content-type-options']).toBe('nosniff');
    expect(reply.headers['access-control-allow-origin']).toBeUndefined();
    const reading = ReadingSchema.parse(json(reply));
    expect(reading).toMatchObject({ source: 'micro', etape: 0, mesure: null, consigne: { id: 'PROFIL_DU_PIANO' } });
  });

  it('runs commands and refuses invalid ones', async () => {
    expect((await post('/api/command', { type: 'setProfile', profile: { ...defaultProfile(), keyCount: 85 } })).status).toBe(200);
    const state = json(await call('/api/state')) as unknown as UiState;
    expect(state.profile.keyCount).toBe(85);
    expect(state.reading.etape).toBe(1);
    expect((await post('/api/command', { type: 'nope' })).status).toBe(400);
    expect((await post('/api/command', { type: 'acceptDayPitch' })).status).toBe(422);
  });

  it('relays refusals of the regler tool', async () => {
    const refused = await post('/api/settings', { a4_hz: 446 });
    expect(refused.status).toBe(422);
    expect(json(refused).refus).toMatch(/la 3/);
    expect((await post('/api/settings', { tempo: 3 })).status).toBe(400);
    expect((await call('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' })).status).toBe(400);
  });

  it('keeps the last photo only, with the note locked when it was taken', async () => {
    expect((await call('/api/photo')).status).toBe(404);
    expect((await call('/api/photo/meta')).status).toBe(404);
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0xff, 0xd9]);
    const upload = async (body: Buffer) => call('/api/photo', { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body });
    expect((await upload(jpeg)).status).toBe(200);
    expect((await upload(Buffer.concat([jpeg, Buffer.from([1])]))).status).toBe(200);
    expect(json(await call('/api/photo/meta')).note).toBe('la 3 (A4)');
    expect((await call('/api/photo')).body.length).toBe(jpeg.length + 1);
    expect((await readdir(dataDir)).filter((f) => f.startsWith('last-photo')).sort()).toEqual(['last-photo.jpg', 'last-photo.json']);
    expect((await upload(Buffer.from('not a jpeg'))).status).toBe(400);
    expect((await call('/api/photo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status).toBe(415);
  });

  it('answers 404 on unknown API routes', async () => {
    expect((await call('/api/nope')).status).toBe(404);
    expect((await post('/nope', {})).status).toBe(404);
  });
});

describe('loopback only (ADR 0003)', () => {
  it('refuses a foreign Host, a foreign Origin, and a cross-site write', async () => {
    expect((await call('/api/reading', { headers: { host: 'evil.example' } })).status).toBe(421);
    expect((await call('/api/reading', { headers: { origin: 'http://evil.example' } })).status).toBe(403);
    expect((await call('/api/command', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })).status).toBe(415);
  });

  it('refuses a WebSocket without Origin, or from another site', async () => {
    const attempt = (headers: Record<string, string>) =>
      new Promise<string>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${app.port}/ws`, { headers });
        ws.on('open', () => {
          ws.close();
          resolve('open');
        });
        ws.on('error', () => resolve('refused'));
      });
    expect(await attempt({})).toBe('refused');
    expect(await attempt({ origin: 'http://evil.example' })).toBe('refused');
    expect(await attempt({ origin: `http://127.0.0.1:${app.port}` })).toBe('open');
  });

  it('makes no outgoing request: no client network call in the server or core sources', async () => {
    const files = async (dir: string): Promise<string[]> =>
      (await readdir(dir, { recursive: true })).filter((f) => f.endsWith('.ts')).map((f) => join(dir, f));
    const root = join(import.meta.dirname, '../../..');
    const sources = [...(await files(join(root, 'apps/server/src'))), ...(await files(join(root, 'packages/core/src')))];
    const forbidden = /\bfetch\(|http\.request|https|node:https|node:net|node:dgram|node:tls|\.connect\(|WebSocket\(/;
    for (const file of sources) expect(await readFile(file, 'utf8'), file).not.toMatch(forbidden);
  });
});

describe('WebSocket', () => {
  it('sends the state, accepts a hello and microphone frames', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${app.port}/ws`, { headers: { origin: `http://127.0.0.1:${app.port}` } });
    const first = await new Promise<UiState>((resolve) => ws.once('message', (data) => resolve((JSON.parse(String(data)) as { state: UiState }).state)));
    expect(first.profile.keyCount).toBe(85);
    ws.send(JSON.stringify({ type: 'hello', sampleRate: 48_000 }));
    ws.send('not json');
    ws.send(Buffer.alloc(3));
    const frame = new Float32Array(1024).fill(0.25);
    ws.send(Buffer.from(frame.buffer));
    const next = await new Promise<UiState>((resolve) => ws.once('message', (data) => resolve((JSON.parse(String(data)) as { state: UiState }).state)));
    expect(next.level?.peak).toBeCloseTo(0.25, 5);
    ws.close();
  });

  it('refuses another path', async () => {
    const result = await new Promise<string>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${app.port}/other`, { headers: { origin: `http://127.0.0.1:${app.port}` } });
      ws.on('open', () => resolve('open'));
      ws.on('error', () => resolve('refused'));
    });
    expect(result).toBe('refused');
  });
});

describe('static UI', () => {
  it('serves the built files and the app shell, nothing outside', async () => {
    expect((await call('/')).body.toString()).toContain('<title>Oreille</title>');
    const script = await call('/app.js');
    expect(script.headers['content-type']).toBe('text/javascript; charset=utf-8');
    expect((await call('/etape/4')).body.toString()).toContain('<title>Oreille</title>');
    expect((await call('/missing.js')).status).toBe(404);
    expect((await call('/..%2f..%2fetc%2fpasswd')).status).toBe(404);
  });
});
