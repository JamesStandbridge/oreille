import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PhotoMetaSchema, SettingsSchema } from '@oreille/core';
import { createGuard, SECURITY_HEADERS } from './guard.ts';
import { FakeSession } from './fake-session.ts';

export const HOST = '127.0.0.1';
export const DEFAULT_PORT = 4400;
const MAX_BODY_BYTES = 16 * 1024;

export type AppOptions = {
  readonly port: number;
  readonly dataDir: string;
  readonly now?: () => number;
};

export type App = { readonly server: Server; readonly port: number; close(): Promise<void> };

class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function send(res: ServerResponse, status: number, body: string | Buffer, contentType: string): void {
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': contentType, 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function sendJson(res: ServerResponse, status: number, value: unknown): void {
  send(res, status, JSON.stringify(value), 'application/json; charset=utf-8');
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'Requête trop grosse');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'JSON invalide');
  }
}

const SPIKE_PAGE = `<!doctype html><html lang="fr"><meta charset="utf-8"><title>Oreille</title>
<body style="font-family:system-ui;margin:3rem"><h1>Oreille</h1><p>Spike MCP : l’interface arrive plus tard.</p></body></html>`;

export async function startApp(options: AppOptions): Promise<App> {
  const now = options.now ?? Date.now;
  const session = new FakeSession(now());
  let guard = createGuard({ port: options.port });

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const key = `${req.method} ${url.pathname}`;

    switch (key) {
      case 'GET /':
        return send(res, 200, SPIKE_PAGE, 'text/html; charset=utf-8');
      case 'GET /api/reading':
        return sendJson(res, 200, session.reading(now()));
      case 'POST /api/settings': {
        const parsed = SettingsSchema.safeParse(await readJson(req));
        if (!parsed.success) {
          return sendJson(res, 400, { ok: false, refus: `Réglage invalide : ${parsed.error.issues.map((i) => i.message).join(' ; ')}` });
        }
        const result = session.apply(parsed.data, now());
        return sendJson(res, result.ok ? 200 : 422, result);
      }
      case 'GET /api/photo':
        return send(res, 200, await readPhoto(options.dataDir), 'image/jpeg');
      case 'GET /api/photo/meta':
        return sendJson(res, 200, await readPhotoMeta(options.dataDir));
      default:
        throw new HttpError(404, 'Introuvable');
    }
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

  // No WebSocket in the spike: refuse every upgrade explicitly.
  server.on('upgrade', (_req, socket) => socket.destroy());

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, HOST, resolve);
  });
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : options.port;
  guard = createGuard({ port });

  return {
    server,
    port,
    close: () => new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
  };
}

async function readPhoto(dataDir: string): Promise<Buffer> {
  try {
    return await readFile(join(dataDir, 'last-photo.jpg'));
  } catch {
    throw new HttpError(404, 'Aucune photo');
  }
}

async function readPhotoMeta(dataDir: string): Promise<unknown> {
  let raw: string;
  try {
    raw = await readFile(join(dataDir, 'last-photo.json'), 'utf8');
  } catch {
    throw new HttpError(404, 'Aucune photo');
  }
  return PhotoMetaSchema.parse(JSON.parse(raw));
}
