import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createToolsServer, DEFAULT_BASE_URL } from './server.ts';

const server = createToolsServer(process.env.OREILLE_URL ?? DEFAULT_BASE_URL);
await server.connect(new StdioServerTransport());
