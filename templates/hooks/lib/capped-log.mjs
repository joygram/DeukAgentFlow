import { appendFileSync, mkdirSync, statSync, truncateSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const MAX_LOG_BYTES = 1024 * 1024;

export function appendPersonaLog(fileName, line) {
  try {
    const dir = join(homedir(), '.deuk', 'persona');
    mkdirSync(dir, { recursive: true });
    const path = join(dir, fileName);
    try {
      if (statSync(path).size > MAX_LOG_BYTES) truncateSync(path, 0);
    } catch {}
    appendFileSync(path, line);
  } catch {}
}
