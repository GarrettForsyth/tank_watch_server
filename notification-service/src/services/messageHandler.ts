/*******************************************************************************
 * Filename: messageHandler.ts
 * Project: Tank Watch (Server)
 * Author: Garrett Forsyth
 * Date: December 9th 2026
 * Description: Handles notification:dispatch messages from Redis.
 *
 * Parses and validates each message, applies the per-sensor cooldown (breach
 * alerts only) and sends the notification. If FCM rejects the push token as stale, reports it
 * so core-api can delete it. External calls (Redis, FCM) are injected so the
 * logic can be tested without them. handleMessage never rejects: a bad
 * message or a failing dependency is logged and dropped, so one message can't
 * take the service down.
 ******************************************************************************/
import { BreachType, NotificationDispatch, ReportingStatusDispatch, SensorBreachDispatch } from '@tankwatch/shared-infra';

export interface MessageHandlerDeps {
  isOnCooldown(sensorId: string, breach: BreachType): Promise<boolean>;
  setCooldown(sensorId: string, breach: BreachType): Promise<void>;
  sendNotification(dispatch: NotificationDispatch): Promise<void>;
  reportInvalidToken(token: string): Promise<void>;
}

/* FCM error codes meaning the token will never work again and should be dropped */
const STALE_TOKEN_ERROR_CODES: readonly string[] = [
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
];

export function isStaleTokenError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && STALE_TOKEN_ERROR_CODES.includes(code);
}

const BREACH_TYPES: readonly string[] = Object.values(BreachType);

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

export function isSensorBreachDispatch(value: unknown): value is SensorBreachDispatch {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    v['type'] === 'sensor_breach' &&
    isNonEmptyString(v['sensorId']) &&
    isNonEmptyString(v['pushToken']) &&
    typeof v['tankName'] === 'string' &&
    typeof v['sensorDisplayName'] === 'string' &&
    typeof v['measurementType'] === 'string' &&
    typeof v['value'] === 'number' &&
    Number.isFinite(v['value']) &&
    typeof v['breachType'] === 'string' &&
    BREACH_TYPES.includes(v['breachType'])
  );
}

export function isReportingStatusDispatch(value: unknown): value is ReportingStatusDispatch {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    v['type'] === 'reporting_status' &&
    (v['scope'] === 'device' || v['scope'] === 'sensor') &&
    (v['status'] === 'offline' || v['status'] === 'online') &&
    isNonEmptyString(v['sensorId']) &&
    isNonEmptyString(v['pushToken']) &&
    typeof v['tankName'] === 'string' &&
    typeof v['deviceName'] === 'string' &&
    typeof v['sensorDisplayName'] === 'string' &&
    isNonEmptyString(v['lastSeen'])
  );
}

/* Returns the parsed dispatch, or null if the message is malformed or of an unknown type */
export function parseDispatch(message: string): NotificationDispatch | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(message);
  } catch {
    console.warn('Dropping notification message that is not valid JSON:', message);
    return null;
  }

  if (isSensorBreachDispatch(parsed)) return parsed;
  if (isReportingStatusDispatch(parsed)) return parsed;

  console.warn('Dropping notification message with unknown type or invalid fields:', message);
  return null;
}

/* Sends the notification. Returns whether it was sent; failures are logged, and stale tokens reported. */
async function send(dispatch: NotificationDispatch, deps: MessageHandlerDeps): Promise<boolean> {
  const { sensorId } = dispatch;
  try {
    await deps.sendNotification(dispatch);
    return true;
  } catch (error) {
    if (isStaleTokenError(error)) {
      console.warn(`Push token for sensor ${sensorId} is no longer valid, reporting it for removal`);
      try {
        await deps.reportInvalidToken(dispatch.pushToken);
      } catch (reportError) {
        console.error('Failed to report invalid push token:', reportError);
      }
      return false;
    }
    console.error(`Failed to send ${dispatch.type} notification for sensor ${sensorId}:`, error);
    return false;
  }
}

async function handleSensorBreach(dispatch: SensorBreachDispatch, deps: MessageHandlerDeps): Promise<void> {
  const { sensorId, breachType } = dispatch;

  let onCooldown: boolean;
  try {
    onCooldown = await deps.isOnCooldown(sensorId, breachType);
  } catch (error) {
    // Skip rather than risk repeat alerts; the next breach reading retries.
    console.error(`Failed to check cooldown for sensor ${sensorId}, skipping notification:`, error);
    return;
  }

  if (onCooldown) {
    console.log(`Suppressed notification for sensor ${sensorId} (${breachType}): on cooldown`);
    return;
  }

  if (!(await send(dispatch, deps))) return;
  console.log(`Notification sent for sensor ${sensorId}: ${breachType}`);

  try {
    await deps.setCooldown(sensorId, breachType);
  } catch (error) {
    console.error(`Notification sent but failed to set cooldown for sensor ${sensorId}:`, error);
  }
}

/*
 * No cooldown: the consumer only publishes when a sensor changes state, and a
 * sensor has to be quiet for the whole offline threshold to change again.
 */
async function handleReportingStatus(dispatch: ReportingStatusDispatch, deps: MessageHandlerDeps): Promise<void> {
  if (await send(dispatch, deps)) {
    console.log(`Notification sent: ${dispatch.scope} ${dispatch.status} (sensor ${dispatch.sensorId})`);
  }
}

export async function handleMessage(message: string, deps: MessageHandlerDeps): Promise<void> {
  try {
    const dispatch = parseDispatch(message);
    if (dispatch === null) return;

    switch (dispatch.type) {
      case 'sensor_breach':
        await handleSensorBreach(dispatch, deps);
        break;
      case 'reporting_status':
        await handleReportingStatus(dispatch, deps);
        break;
    }
  } catch (error) {
    console.error('Unexpected error handling notification message:', error);
  }
}
