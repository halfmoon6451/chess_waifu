import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { Engine } from '../src/engine.js';

const FILE = fileURLToPath(new URL('../vendor/stockfish/stockfish-19-lite-single.js', import.meta.url));

export function nodeEngine() {
  const child = spawn(process.execPath, [FILE], { stdio: ['pipe', 'pipe', 'inherit'] });
  const rl = createInterface({ input: child.stdout });
  return new Engine({
    post: (s) => child.stdin.write(`${s}\n`),
    onLine: (f) => rl.on('line', (l) => f(l.trim())),
    close: () => child.kill(),
  });
}
