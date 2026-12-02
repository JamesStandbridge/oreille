import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_PORT, HOST, startApp } from './app.ts';

const dataDir = process.env.OREILLE_DATA_DIR ?? join(import.meta.dirname, '../../../data');
const uiDist = join(import.meta.dirname, '../../ui/dist');
const app = await startApp({
  port: Number(process.env.OREILLE_PORT ?? DEFAULT_PORT),
  dataDir,
  uiDir: existsSync(uiDist) ? uiDist : undefined,
  devOrigin: process.env.OREILLE_DEV_ORIGIN,
}).catch((error: unknown) => {
  if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') {
    process.stderr.write(
      `Oreille : le port ${DEFAULT_PORT} est déjà pris (un autre « npm start » tourne ?).\n` +
        `Pour voir qui l'occupe : lsof -nP -iTCP:${DEFAULT_PORT} -sTCP:LISTEN\n`,
    );
    process.exit(1);
  }
  throw error;
});
process.stderr.write(`Oreille : http://${HOST}:${app.port}\n`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void app.close().finally(() => process.exit(0)));
}
