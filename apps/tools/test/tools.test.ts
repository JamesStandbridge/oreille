import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type App } from '@oreille/server';

let app: App;
let dataDir: string;
let client: Client;

function text(result: Awaited<ReturnType<Client['callTool']>>, index = 0): string {
  const block = (result.content as { type: string; text?: string }[])[index];
  return block?.text ?? '';
}

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'oreille-tools-'));
  app = await startApp({ port: 0, dataDir });
  client = new Client({ name: 'oreille-test', version: '0.0.0' });
  // End to end over real stdio, exactly as Claude Code launches it.
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [join(import.meta.dirname, '../src/main.ts')],
      env: { ...process.env, OREILLE_URL: `http://127.0.0.1:${app.port}` } as Record<string, string>,
    }),
  );
});

afterAll(async () => {
  await client.close();
  await app.close();
  await rm(dataDir, { recursive: true, force: true });
});

describe('MCP tools over stdio', () => {
  it('lists the three tools with ASCII names', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['lire_mesure', 'regler', 'voir_photo']);
  });

  it('lire_mesure returns the server state verbatim', async () => {
    const result = await client.callTool({ name: 'lire_mesure', arguments: {} });
    expect(result.isError).toBeFalsy();
    const reading = JSON.parse(text(result));
    expect(reading).toMatchObject({ source: 'micro', etape: 0, mesure: null, consigne: { id: 'PROFIL_DU_PIANO' } });
  });

  it('regler relays the server’s refusal verbatim', async () => {
    const refused = await client.callTool({ name: 'regler', arguments: { a4_hz: 446 } });
    expect(refused.isError).toBe(true);
    expect(text(refused)).toBe('Écoute d’abord le la 3 (étape 1) : la hauteur du jour en dépend.');
    const step = await client.callTool({ name: 'regler', arguments: { note: 'C#4' } });
    expect(text(step)).toBe('Le choix de la note se fait à l’étape 4.');
  });

  it('voir_photo says there is none, then returns the JPEG and its metadata', async () => {
    const none = await client.callTool({ name: 'voir_photo', arguments: {} });
    expect(none.isError).toBe(true);

    await writeFile(join(dataDir, 'last-photo.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    await writeFile(join(dataDir, 'last-photo.json'), JSON.stringify({ pris_a: '2026-12-01T17:00:00.000Z', note: 'la 3 (A4)' }));
    const photo = await client.callTool({ name: 'voir_photo', arguments: {} });
    const [image] = photo.content as { type: string; mimeType?: string; data?: string }[];
    expect(image).toMatchObject({ type: 'image', mimeType: 'image/jpeg', data: '/9j/2Q==' });
    expect(JSON.parse(text(photo, 1)).note).toBe('la 3 (A4)');
  });

  it('reports a stopped server explicitly instead of inventing a state', async () => {
    const lonely = new Client({ name: 'oreille-test', version: '0.0.0' });
    await lonely.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [join(import.meta.dirname, '../src/main.ts')],
        env: { ...process.env, OREILLE_URL: 'http://127.0.0.1:9' } as Record<string, string>,
      }),
    );
    const result = await lonely.callTool({ name: 'lire_mesure', arguments: {} });
    await lonely.close();
    expect(result.isError).toBe(true);
    expect(text(result)).toMatch(/npm start/);
  });
});
