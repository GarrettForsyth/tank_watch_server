/*******************************************************************************
 * Filename: health/index.ts
 * Project: Tank Watch (Server)
 * Author: Garrett Forsyth
 * Date: December 9th 2026
 * Description: Heartbeat for services that don't serve HTTP.
 *
 * The consumer and notification-service have no HTTP port for a Docker
 * healthcheck to call. Instead they write the current time to a file while
 * they're healthy, and the healthcheck (health/check.ts) fails if the file
 * is missing or stale.
 ******************************************************************************/
import { writeFileSync } from 'fs';

export const HEARTBEAT_FILE = process.env.HEARTBEAT_FILE ?? '/tmp/tankwatch-heartbeat';
export const HEARTBEAT_INTERVAL_MS = 15 * 1000;

/* The healthcheck allows a few missed writes before calling the service unhealthy */
export const HEARTBEAT_MAX_AGE_MS = 3 * HEARTBEAT_INTERVAL_MS;

/*
 * Writes the heartbeat file every 15 seconds while isHealthy() returns true.
 * Logs when health changes so an unhealthy container's logs say why.
 */
export function startHeartbeat(name: string, isHealthy: () => boolean): NodeJS.Timeout {
  let wasHealthy: boolean | null = null;

  const beat = () => {
    let healthy = false;
    try {
      healthy = isHealthy();
      if (healthy) writeFileSync(HEARTBEAT_FILE, String(Date.now()));
    } catch (error) {
      console.error(`[health] ${name} heartbeat failed:`, error);
      healthy = false;
    }
    if (healthy !== wasHealthy) {
      console.log(`[health] ${name} is ${healthy ? 'healthy' : 'unhealthy'}`);
      wasHealthy = healthy;
    }
  };

  beat();
  return setInterval(beat, HEARTBEAT_INTERVAL_MS);
}
