// Runs the real-engine integration tests (cross-platform replacement for `ENGINE_TESTS=1 vitest run`).
import { spawnSync } from 'node:child_process';
const r = spawnSync('npx', ['vitest', 'run', ...process.argv.slice(2)], { stdio: 'inherit', shell: true, env: { ...process.env, ENGINE_TESTS: '1' } });
process.exit(r.status ?? 1);
