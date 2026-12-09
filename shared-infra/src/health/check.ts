/*******************************************************************************
 * Filename: health/check.ts
 * Project: Tank Watch (Server)
 * Author: Garrett Forsyth
 * Date: December 9th 2026
 * Description: Docker healthcheck command for the Node services.
 *
 * The runtime image has no curl or wget, so docker-compose.yml runs this:
 *
 *   node /app/shared-infra/dist/health/check.js http://localhost:3001/health
 *   node /app/shared-infra/dist/health/check.js --heartbeat
 *
 * Exits 0 when healthy and 1 otherwise, printing the reason.
 ******************************************************************************/
import { statSync } from 'fs';
import { HEARTBEAT_FILE, HEARTBEAT_MAX_AGE_MS } from './index';

const TIMEOUT_MS = 4000;

function fail(reason: string): never {
  console.error(`unhealthy: ${reason}`);
  process.exit(1);
}

function checkHeartbeat(): void {
  let ageMs: number;
  try {
    ageMs = Date.now() - statSync(HEARTBEAT_FILE).mtimeMs;
  } catch {
    fail(`no heartbeat file at ${HEARTBEAT_FILE}`);
  }
  if (ageMs > HEARTBEAT_MAX_AGE_MS) fail(`last heartbeat ${Math.round(ageMs / 1000)}s ago`);
  process.exit(0);
}

async function checkUrl(url: string): Promise<void> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) fail(`${url} returned ${res.status}`);
  } catch (error) {
    fail(`${url} unreachable: ${error instanceof Error ? error.message : String(error)}`);
  }
  process.exit(0);
}

const target = process.argv[2];
if (target === '--heartbeat') checkHeartbeat();
else if (target?.startsWith('http')) void checkUrl(target);
else fail('usage: check.js <url> | --heartbeat');
