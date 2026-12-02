/**
 * MCP tools: a thin client of the local HTTP API (ADR 0011). No logic of its own.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { PhotoMetaSchema, ReadingSchema, SettingsResultSchema, SettingsShape } from '@oreille/core';

export const DEFAULT_BASE_URL = 'http://127.0.0.1:4400';
const SERVER_DOWN = 'Serveur Oreille injoignable : lance « npm start » dans le dossier du projet.';

class ApiError extends Error {}

async function api(baseUrl: string, path: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(new URL(path, baseUrl), { ...init, signal: AbortSignal.timeout(3000) });
  } catch {
    throw new ApiError(SERVER_DOWN);
  }
  return response;
}

function failure(message: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: message }] };
}

function json(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] };
}

async function guarded(run: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await run();
  } catch (error) {
    return failure(error instanceof ApiError ? error.message : `Erreur inattendue : ${String(error)}`);
  }
}

export function createToolsServer(baseUrl = DEFAULT_BASE_URL): McpServer {
  const server = new McpServer({ name: 'oreille', version: '0.1.0' });

  server.registerTool(
    'lire_mesure',
    {
      title: 'Lire la mesure',
      description:
        'État courant de l’accord : note verrouillée, cible, dernière mesure (null si aucune), consigne à répéter mot pour mot, alertes. ' +
        'Appeler avant chaque consigne. Si mesure est null ou age_ms > 2000 : dire « Joue la note ».',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      guarded(async () => {
        const response = await api(baseUrl, '/api/reading');
        if (!response.ok) return failure(`Lecture impossible (HTTP ${response.status}).`);
        return json(ReadingSchema.parse(await response.json()));
      }),
  );

  server.registerTool(
    'voir_photo',
    {
      title: 'Voir la dernière photo',
      description:
        'Dernière photo prise (touche P) avec son horodatage et la note verrouillée à la prise. ' +
        'Sert à vérifier les sourdines et la clé sur la cheville ; ne dit jamais si une corde est juste.',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      guarded(async () => {
        const [image, meta] = await Promise.all([api(baseUrl, '/api/photo'), api(baseUrl, '/api/photo/meta')]);
        if (image.status === 404 || meta.status === 404) return failure('Aucune photo : appuie sur P dans l’interface.');
        if (!image.ok || !meta.ok) return failure(`Photo illisible (HTTP ${image.status}/${meta.status}).`);
        const info = PhotoMetaSchema.parse(await meta.json());
        const data = Buffer.from(await image.arrayBuffer()).toString('base64');
        return {
          content: [
            { type: 'image', data, mimeType: 'image/jpeg' },
            { type: 'text', text: JSON.stringify(info) },
          ],
        };
      }),
  );

  server.registerTool(
    'regler',
    {
      title: 'Régler la session',
      description:
        'Change la note, la hauteur du la (a4_hz), l’étape, le passage ou la corde. Le serveur valide les bornes ' +
        'et peut refuser avec un motif, à relayer tel quel. N’appeler qu’à la demande de James.',
      inputSchema: SettingsShape,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (settings) =>
      guarded(async () => {
        const response = await api(baseUrl, '/api/settings', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(settings),
        });
        const body: unknown = await response.json();
        const result = SettingsResultSchema.safeParse(body);
        if (!result.success) return failure(`Réponse inattendue (HTTP ${response.status}) : ${JSON.stringify(body)}`);
        // The server's reason is relayed verbatim (CLAUDE.md, coaching rule 8).
        return result.data.ok ? json(result.data.etat) : failure(result.data.refus);
      }),
  );

  return server;
}
