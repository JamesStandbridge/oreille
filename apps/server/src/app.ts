/**
 * HTTP + WebSocket server on the loopback only (ADR 0003). Routes:
 *   GET  /api/reading        lire_mesure
 *   POST /api/settings       regler
 *   GET  /api/state          full UI state
 *   POST /api/command        UI commands
 *   GET  /api/photo(/meta)   last photo; POST /api/photo (image/jpeg) replaces it
 *   GET  /ws                 WebSocket: hello, then Float32 PCM frames in; state out
 *   GET  /*                  the built UI (apps/ui/dist)
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { CommandSchema, createTestSignal, PhotoMetaSchema, SettingsSchema, type PhotoMeta, type ServerMessage, type TestSignal } from '@oreille/core';
import { createGuard, SECURITY_HEADERS } from './guard.ts';
import { Engine } from './engine/engine.ts';
import { loadSession, SessionWriter, writeFileAtomic } from './session/store.ts';

export const HOST = '127.0.0.1';
export const DEFAULT_PORT = 4400;
const MAX_JSON_BYTES = 16 * 1024;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const MAX_FRAME_BYTES = 64 * 1024;
const STATE_INTERVAL_MS = 50;
const TEST_TICK_MS = 20;
const TEST_FRAME = 1024;

export type AppOptions = {
  readonly port: number;
  readonly dataDir: string;
  readonly uiDir?: string;
  readonly now?: () => number;
  /** Extra origin allowed (the Vite dev server). */
  readonly devOrigin?: string;
};

export type App = {
  readonly server: Server;
  readonly port: number;
  readonly engine: Engine;
  /** Writes the pending session now (tests, shutdown). */
  flush(): Promise<void>;
  close(): Promise<void>;
};

class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
};

function send(res: ServerResponse, status: number, body: string | Buffer, contentType: string): void {
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': contentType, 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function sendJson(res: ServerResponse, status: number, value: unknown): void {
  send(res, status, JSON.stringify(value), 'application/json; charset=utf-8');
}

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'Requête trop grosse');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const body = await readBody(req, MAX_JSON_BYTES);
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    throw new HttpError(400, 'JSON invalide');
  }
}

const NO_UI_PAGE = `<!doctype html><html lang="fr"><meta charset="utf-8"><title>Oreille</title>
<body style="font-family:system-ui;margin:3rem"><h1>Oreille</h1><p>L’interface n’est pas construite : lance <code>npm start</code>.</p></body></html>`;

async function readPhotoMeta(dataDir: string): Promise<PhotoMeta | null> {
  try {
    return PhotoMetaSchema.parse(JSON.parse(await readFile(join(dataDir, 'last-photo.json'), 'utf8')));
  } catch {
    return null;
  }
}

export async function startApp(options: AppOptions): Promise<App> {
  const now = options.now ?? Date.now;
  const { session, problem } = await loadSession(options.dataDir, now());
  if (problem) process.stderr.write(`oreille: ${problem}\n`);
  const writer = new SessionWriter(options.dataDir);
  const engine = new Engine({ session, now, persist: (s, urgent) => writer.save(s, urgent) });
  const photo = await readPhotoMeta(options.dataDir);
  if (photo) engine.photoTaken(photo);

  let guard = createGuard({ port: options.port, extraOrigins: options.devOrigin ? [options.devOrigin] : [] });

  async function serveStatic(pathname: string, res: ServerResponse): Promise<void> {
    if (options.uiDir === undefined) return send(res, 200, NO_UI_PAGE, 'text/html; charset=utf-8');
    const root = normalize(options.uiDir + sep);
    const relative = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
    const file = normalize(join(root, relative));
    if (!file.startsWith(root)) throw new HttpError(404, 'Introuvable');
    const exists = await stat(file).then((s) => s.isFile(), () => false);
    if (exists) return send(res, 200, await readFile(file), CONTENT_TYPES[extname(file)] ?? 'application/octet-stream');
    // Unknown paths without an extension fall back to the app shell.
    if (extname(file) !== '') throw new HttpError(404, 'Introuvable');
    const index = join(root, 'index.html');
    const hasIndex = await stat(index).then((s) => s.isFile(), () => false);
    return hasIndex ? send(res, 200, await readFile(index), CONTENT_TYPES['.html'] as string) : send(res, 200, NO_UI_PAGE, 'text/html; charset=utf-8');
  }

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const key = `${req.method} ${url.pathname}`;

    switch (key) {
      case 'GET /api/reading':
        return sendJson(res, 200, engine.reading());
      case 'GET /api/state':
        return sendJson(res, 200, engine.uiState());
      case 'POST /api/settings': {
        const parsed = SettingsSchema.safeParse(await readJson(req));
        if (!parsed.success) {
          return sendJson(res, 400, { ok: false, refus: `Réglage invalide : ${parsed.error.issues.map((i) => i.message).join(' ; ')}` });
        }
        const result = engine.regler(parsed.data);
        return sendJson(res, result.ok ? 200 : 422, result);
      }
      case 'POST /api/command': {
        const parsed = CommandSchema.safeParse(await readJson(req));
        if (!parsed.success) return sendJson(res, 400, { ok: false, refus: 'Commande invalide.' });
        const result = engine.command(parsed.data);
        if (parsed.data.type === 'setSource') restartTestSignal();
        return sendJson(res, result.ok ? 200 : 422, result);
      }
      case 'GET /api/photo':
        try {
          return send(res, 200, await readFile(join(options.dataDir, 'last-photo.jpg')), 'image/jpeg');
        } catch {
          throw new HttpError(404, 'Aucune photo');
        }
      case 'GET /api/photo/meta': {
        const meta = await readPhotoMeta(options.dataDir);
        if (meta === null) throw new HttpError(404, 'Aucune photo');
        return sendJson(res, 200, meta);
      }
      case 'POST /api/photo': {
        if (req.headers['content-type'] !== 'image/jpeg') throw new HttpError(415, 'image/jpeg requis');
        const jpeg = await readBody(req, MAX_PHOTO_BYTES);
        if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new HttpError(400, 'Ce n’est pas un JPEG');
        const meta: PhotoMeta = { pris_a: new Date(now()).toISOString(), note: engine.currentLabel() };
        await writeFileAtomic(options.dataDir, 'last-photo.jpg', jpeg);
        await writeFileAtomic(options.dataDir, 'last-photo.json', JSON.stringify(meta));
        engine.photoTaken(meta);
        return sendJson(res, 200, meta);
      }
    }
    if (req.method === 'GET' && !url.pathname.startsWith('/api/') && url.pathname !== '/ws') return serveStatic(url.pathname, res);
    throw new HttpError(404, 'Introuvable');
  }

  const server = createServer((req, res) => {
    const verdict = guard({
      host: req.headers.host,
      origin: req.headers.origin,
      method: req.method ?? 'GET',
      contentType: req.headers['content-type'],
      isUpgrade: false,
    });
    if (!verdict.ok) return send(res, verdict.status, verdict.reason, 'text/plain; charset=utf-8');
    route(req, res).catch((error: unknown) => {
      if (error instanceof HttpError) return sendJson(res, error.status, { erreur: error.message });
      process.stderr.write(`oreille: ${error instanceof Error ? error.stack : String(error)}\n`);
      if (!res.headersSent) sendJson(res, 500, { erreur: 'Erreur interne' });
    });
  });

  // — WebSocket: microphone frames in, state out.
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES });
  const clients = new Set<WebSocket>();
  server.on('upgrade', (req, socket, head) => {
    const verdict = guard({ host: req.headers.host, origin: req.headers.origin, method: 'GET', contentType: undefined, isUpgrade: true });
    const path = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    if (!verdict.ok || path !== '/ws') {
      socket.end(`HTTP/1.1 ${verdict.ok ? 404 : verdict.status} Refused\r\nConnection: close\r\n\r\n`);
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      clients.add(ws);
      ws.on('close', () => clients.delete(ws));
      ws.on('message', (data, isBinary) => {
        if (!isBinary) {
          try {
            const message = JSON.parse(String(data)) as { type?: unknown; sampleRate?: unknown };
            if (message.type === 'hello' && typeof message.sampleRate === 'number' && message.sampleRate >= 8000 && message.sampleRate <= 192_000) {
              engine.setSampleRate(message.sampleRate);
            }
          } catch {
            // Ignore malformed control messages.
          }
          return;
        }
        const buffer = data as Buffer;
        if (buffer.byteLength % 4 !== 0) return;
        // Copy: the Buffer may share a larger pool and be unaligned for a Float32Array.
        const frame = new Float32Array(buffer.byteLength / 4);
        new Uint8Array(frame.buffer).set(buffer);
        engine.pushFrame(frame, 'micro');
      });
      ws.send(JSON.stringify({ type: 'state', state: engine.uiState() } satisfies ServerMessage));
    });
  });

  // State broadcast, throttled.
  let dirty = false;
  engine.onChange(() => {
    dirty = true;
  });
  const broadcaster = setInterval(() => {
    if (!dirty || clients.size === 0) return;
    dirty = false;
    const message = JSON.stringify({ type: 'state', state: engine.uiState() } satisfies ServerMessage);
    for (const ws of clients) if (ws.readyState === ws.OPEN) ws.send(message);
  }, STATE_INTERVAL_MS);

  // — Test signal: frames injected at the same point as microphone frames (ADR 0012).
  let testSignal: TestSignal | null = null;
  let testStartedAt = 0;
  let testProduced = 0;
  function restartTestSignal(): void {
    const s = engine.session;
    testSignal = s.source === 'test' ? createTestSignal({ sampleRate: engine.sampleRate, secondString: s.testSecondString }) : null;
    testStartedAt = now();
    testProduced = 0;
  }
  restartTestSignal();
  const testTicker = setInterval(() => {
    if (testSignal === null) return;
    const due = Math.floor(((now() - testStartedAt) / 1000) * engine.sampleRate);
    while (due - testProduced >= TEST_FRAME) {
      engine.pushFrame(testSignal.next(TEST_FRAME), 'test');
      testProduced += TEST_FRAME;
    }
  }, TEST_TICK_MS);

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, HOST, resolve);
  });
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : options.port;
  guard = createGuard({ port, extraOrigins: options.devOrigin ? [options.devOrigin] : [] });

  return {
    server,
    port,
    engine,
    flush: () => writer.flush(),
    close: async () => {
      clearInterval(broadcaster);
      clearInterval(testTicker);
      for (const ws of clients) ws.terminate();
      wss.close();
      await writer.flush();
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    },
  };
}
