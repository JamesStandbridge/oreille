import { join } from 'node:path';
import { DEFAULT_PORT, HOST, startApp } from './app.ts';

const dataDir = process.env.OREILLE_DATA_DIR ?? join(import.meta.dirname, '../../../data');
const app = await startApp({ port: DEFAULT_PORT, dataDir }).catch((error: unknown) => {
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
