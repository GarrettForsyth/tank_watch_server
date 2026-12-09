/*******************************************************************************
 * Filename: index.ts
 * Project: Tank Watch (Server)
 * Author: Garrett Forsyth
 * Date: May 7th 2026
 * Description: Handles notifications for tank watch.
 *
 * Watches redis for updates and pushes notifications to Firebase.
 ******************************************************************************/
import dotenv from 'dotenv';
dotenv.config({ path: `.env.${process.env.NODE_ENV}` });
import * as admin from 'firebase-admin';
import { ServiceAccount } from 'firebase-admin';
import { readFileSync } from 'fs';
import { getSubscriber, getPublisher, SensorBreachDispatch, BreachType, CHANNELS, PushTokenInvalid } from '@tankwatch/shared-infra';
import { handleMessage, MessageHandlerDeps } from './services/messageHandler';

const COOLDOWN_SECONDS = 1800; // 30 minutes

function initFirebase(): void {
  const serviceAccount = JSON.parse(
    readFileSync(process.env.FIREBASE_SERVICE_ACCOUNT_PATH!, 'utf-8')
  ) as ServiceAccount;

  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
  });
}

function cooldownKey(sensorId: string, breach: BreachType): string {
  return `cooldown:${sensorId}:${breach}`;
}

async function isOnCooldown(sensorId: string, breach: BreachType): Promise<boolean> {
  const key = cooldownKey(sensorId, breach);
  const result = await getPublisher().get(key);
  return result !== null;
}

async function setCooldown(sensorId: string, breach: BreachType): Promise<void> {
  const key = cooldownKey(sensorId, breach);
  await getPublisher().set(key, '1', 'EX', COOLDOWN_SECONDS);
}

async function sendNotification(dispatch: SensorBreachDispatch): Promise<void> {
  await admin.messaging().send({
    token: dispatch.pushToken,
    data: {
      type: 'notification_threshold_breach',
      sensorId: dispatch.sensorId,
      tankName: dispatch.tankName,
      sensorDisplayName: dispatch.sensorDisplayName,
      value: String(dispatch.value),
      measurementType: dispatch.measurementType,
      breach: dispatch.breachType.toString(),
    },
  });
}

async function reportInvalidToken(token: string): Promise<void> {
  const event: PushTokenInvalid = { token };
  await getPublisher().publish(CHANNELS.PUSH_TOKEN_INVALID, JSON.stringify(event));
}

async function main(): Promise<void> {
  initFirebase();

  const deps: MessageHandlerDeps = { isOnCooldown, setCooldown, sendNotification, reportInvalidToken };

  const subscriber = getSubscriber();
  await subscriber.subscribe(CHANNELS.NOTIFICATION_DISPATCH);
  console.log('Notification service listening...');

  subscriber.on('message', (channel: string, message: string) => {
    if (channel !== CHANNELS.NOTIFICATION_DISPATCH) return;
    // handleMessage never rejects, but guard anyway: an unhandled rejection stops the process.
    handleMessage(message, deps).catch((error) => {
      console.error('Unhandled error in notification message handler:', error);
    });
  });
}

main().catch((error) => {
  console.error('Notification service failed to start:', error);
  process.exit(1);
});
