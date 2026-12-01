import { join } from 'node:path';
import { DEFAULT_PORT, HOST, startApp } from './app.ts';

const dataDir = process.env.OREILLE_DATA_DIR ?? join(import.meta.dirname, '../../../data');
const app = await startApp({ port: DEFAULT_PORT, dataDir });
process.stderr.write(`Oreille : http://${HOST}:${app.port}\n`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void app.close().finally(() => process.exit(0)));
}
