/*******************************************************************************
 * Filename: reportingStatus.ts
 * Project: Tank Watch (Server)
 * Author: Garrett Forsyth
 * Date: December 9th 2026
 * Description: Detects sensors that stop (or resume) sending readings.
 *
 * Every reading records the sensor's last-seen time in Redis, so the state
 * survives consumer restarts. Once a minute a sweep compares those times with
 * the threshold, and publishes a sensor:reporting-status event for each change.
 *
 * Changes are grouped by device: if every sensor on a device goes quiet in the
 * same sweep, one 'device' event is sent instead of one per sensor. The same
 * applies when a device comes back.
 *
 * Only sensors that have reported at least once are tracked. A sensor that is
 * removed for good will alert once, then stay offline without repeating.
 ******************************************************************************/
import { getPublisher, CHANNELS, ReportingStatusChanged } from '@tankwatch/shared-infra';

const LAST_SEEN_KEY = 'reporting:last-seen';   // hash: romAddress -> epoch ms
const DEVICE_KEY = 'reporting:device';         // hash: romAddress -> deviceId
const OFFLINE_KEY = 'reporting:offline';       // set of romAddresses currently offline

const SWEEP_INTERVAL_MS = 60 * 1000;
const DEFAULT_THRESHOLD_MINUTES = 10;

export type SensorSnapshot = {
  romAddress: string
  deviceId: string
  lastSeenMs: number
}

export type SweepResult = {
  events: ReportingStatusChanged[]
  wentOffline: string[]
  cameOnline: string[]
}

export function getThresholdMs(): number {
  const minutes = Number(process.env.REPORTING_OFFLINE_THRESHOLD_MINUTES ?? DEFAULT_THRESHOLD_MINUTES);
  return (Number.isFinite(minutes) && minutes > 0 ? minutes : DEFAULT_THRESHOLD_MINUTES) * 60 * 1000;
}

function toIso(ms: number): string {
  return new Date(ms).toISOString();
}

/*
 * Works out which sensors changed state and the events to publish.
 * Pure, so it can be tested without Redis or timers.
 */
export function computeTransitions(
  sensors: SensorSnapshot[],
  previouslyOffline: ReadonlySet<string>,
  nowMs: number,
  thresholdMs: number,
): SweepResult {
  const byDevice = new Map<string, SensorSnapshot[]>();
  for (const sensor of sensors) {
    const group = byDevice.get(sensor.deviceId) ?? [];
    group.push(sensor);
    byDevice.set(sensor.deviceId, group);
  }

  const events: ReportingStatusChanged[] = [];
  const wentOffline: string[] = [];
  const cameOnline: string[] = [];

  for (const [deviceId, group] of byDevice) {
    const isOffline = (s: SensorSnapshot) => nowMs - s.lastSeenMs > thresholdMs;
    const newlyOffline = group.filter((s) => isOffline(s) && !previouslyOffline.has(s.romAddress));
    const newlyOnline = group.filter((s) => !isOffline(s) && previouslyOffline.has(s.romAddress));
    const stillOffline = group.filter((s) => isOffline(s) && previouslyOffline.has(s.romAddress));

    wentOffline.push(...newlyOffline.map((s) => s.romAddress));
    cameOnline.push(...newlyOnline.map((s) => s.romAddress));

    const latestSeen = (list: SensorSnapshot[]) => toIso(Math.max(...list.map((s) => s.lastSeenMs)));
    const sensorEvent = (s: SensorSnapshot, status: 'offline' | 'online'): ReportingStatusChanged => ({
      deviceId, scope: 'sensor', status, romAddresses: [s.romAddress], lastSeen: toIso(s.lastSeenMs),
    });

    // Offline: the whole device went quiet this sweep, or only some sensors did.
    const allOfflineNow = group.every(isOffline);
    if (newlyOffline.length > 0) {
      if (allOfflineNow) {
        events.push({
          deviceId, scope: 'device', status: 'offline',
          romAddresses: group.map((s) => s.romAddress), lastSeen: latestSeen(group),
        });
      } else {
        events.push(...newlyOffline.map((s) => sensorEvent(s, 'offline')));
      }
    }

    // Online: the device was entirely offline and is back, or single sensors recovered.
    const wasAllOffline = group.every((s) => previouslyOffline.has(s.romAddress));
    if (newlyOnline.length > 0) {
      if (wasAllOffline) {
        events.push({
          deviceId, scope: 'device', status: 'online',
          romAddresses: newlyOnline.map((s) => s.romAddress), lastSeen: latestSeen(newlyOnline),
        });
        // The device alert covered these too; say which probes didn't come back with it.
        events.push(...stillOffline.map((s) => sensorEvent(s, 'offline')));
      } else {
        events.push(...newlyOnline.map((s) => sensorEvent(s, 'online')));
      }
    }
  }

  return { events, wentOffline, cameOnline };
}

/* Called on every valid reading. Fire and forget: a Redis failure is logged, not thrown. */
export function recordReading(romAddress: string, deviceId: string, nowMs: number = Date.now()): void {
  getPublisher()
    .multi()
    .hset(LAST_SEEN_KEY, romAddress, String(nowMs))
    .hset(DEVICE_KEY, romAddress, deviceId)
    .exec()
    .catch((err) => console.error(`[reporting] failed to record last-seen for ${romAddress}:`, err));
}

async function loadSnapshot(): Promise<{ sensors: SensorSnapshot[], offline: Set<string> }> {
  const redis = getPublisher();
  const [lastSeen, devices, offline] = await Promise.all([
    redis.hgetall(LAST_SEEN_KEY),
    redis.hgetall(DEVICE_KEY),
    redis.smembers(OFFLINE_KEY),
  ]);

  const sensors: SensorSnapshot[] = [];
  for (const [romAddress, ms] of Object.entries(lastSeen)) {
    const deviceId = devices[romAddress];
    const lastSeenMs = Number(ms);
    if (!deviceId || !Number.isFinite(lastSeenMs)) continue;
    sensors.push({ romAddress, deviceId, lastSeenMs });
  }
  return { sensors, offline: new Set(offline) };
}

async function sweep(): Promise<void> {
  const { sensors, offline } = await loadSnapshot();
  const result = computeTransitions(sensors, offline, Date.now(), getThresholdMs());
  if (result.events.length === 0) return;

  // Save state before publishing so a failed publish doesn't re-alert next sweep.
  const redis = getPublisher();
  const tx = redis.multi();
  if (result.wentOffline.length > 0) tx.sadd(OFFLINE_KEY, ...result.wentOffline);
  if (result.cameOnline.length > 0) tx.srem(OFFLINE_KEY, ...result.cameOnline);
  await tx.exec();

  for (const event of result.events) {
    await redis.publish(CHANNELS.REPORTING_STATUS_CHANGED, JSON.stringify(event));
    console.log(`[reporting] ${event.scope} ${event.deviceId} ${event.status}: ${event.romAddresses.join(', ')}`);
  }
}

/*
 * Starts the once-a-minute sweep. connectedSinceMs returns when the MQTT
 * connection was last established, or null while disconnected. The sweep is
 * skipped while disconnected and for one threshold after (re)connecting, so a
 * broker outage or a consumer restart doesn't look like every device going
 * offline.
 */
export function startReportingWatchdog(connectedSinceMs: () => number | null): NodeJS.Timeout {
  const thresholdMs = getThresholdMs();
  console.log(`[reporting] offline threshold: ${thresholdMs / 60000} minutes`);

  return setInterval(() => {
    const since = connectedSinceMs();
    if (since === null || Date.now() - since < thresholdMs) return;
    sweep().catch((err) => console.error('[reporting] sweep failed:', err));
  }, SWEEP_INTERVAL_MS);
}
