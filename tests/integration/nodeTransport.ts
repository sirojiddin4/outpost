import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import type { UciTransport } from '../../src/engine/types';

const require = createRequire(import.meta.url);

/**
 * Same Stockfish 19 lite single-threaded build as the browser, run as a Node child process
 * speaking UCI over stdin/stdout (the package's documented Node usage).
 */
export function createNodeTransport(): UciTransport {
  const enginePath: string = require('stockfish').findEngine('lite-single');
  const child = spawn(process.execPath, [enginePath], { stdio: 'pipe' });
  let listener: ((l: string) => void) | null = null;
  let buf = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    buf += chunk;
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).replace(/\r$/, '');
      buf = buf.slice(nl + 1);
      if (line) listener?.(line);
    }
  });
  return {
    send: (cmd) => { child.stdin.write(cmd + '\n'); },
    onLine: (cb) => { listener = cb; },
    terminate: () => { child.kill(); },
  };
}
