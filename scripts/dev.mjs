// npm run dev: the server (accepting the Vite origin) and Vite, together. Ctrl+C stops both.
import { spawn } from 'node:child_process';

const children = [
  spawn(process.execPath, ['apps/server/src/main.ts'], {
    stdio: 'inherit',
    env: { ...process.env, OREILLE_DEV_ORIGIN: 'http://127.0.0.1:5173' },
  }),
  spawn('npm', ['run', 'dev', '-w', '@oreille/ui'], { stdio: 'inherit' }),
];
const stop = () => {
  for (const child of children) child.kill('SIGTERM');
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const child of children) child.on('exit', stop);
