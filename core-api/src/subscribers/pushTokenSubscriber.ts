/*******************************************************************************
 * Filename: pushTokenSubscriber.ts
 * Project: Tank Watch (Server)
 * Author: Garrett Forsyth
 * Date: December 9th 2026
 * Description: Listens for invalid push token events.
 *
 * notification-service publishes push-token:invalid when FCM reports a token
 * as unregistered. core-api owns the push_tokens table, so it deletes the
 * token here. Only rows holding that exact token are removed, so a token the
 * app has refreshed since is kept.
 ******************************************************************************/
import { NotificationRepository } from "../repositories/NotificationRepository"
import { getSubscriber, CHANNELS, PushTokenInvalid } from "@tankwatch/shared-infra"

export function handlePushTokenInvalid(notificationRepository: NotificationRepository, message: string): void {
  let event: PushTokenInvalid
  try {
    event = JSON.parse(message)
  } catch {
    console.warn(`[PushTokenSubscriber] - dropping message that is not valid JSON: ${message}`)
    return
  }
  if (typeof event?.token !== 'string' || event.token.length === 0) {
    console.warn(`[PushTokenSubscriber] - dropping message without a token: ${message}`)
    return
  }

  const deleted = notificationRepository.deleteToken(event.token)
  console.log(`[PushTokenSubscriber] - removed ${deleted} stale push token row(s)`)
}

export function startPushTokenSubscriber(notificationRepository: NotificationRepository) {
  const subscriber = getSubscriber()

  subscriber.subscribe(CHANNELS.PUSH_TOKEN_INVALID, (err) => {
    if (err) throw new Error(`Failed to subscribe to ${CHANNELS.PUSH_TOKEN_INVALID}`)
  })

  // The subscriber connection is shared, so ignore other channels' messages.
  subscriber.on('message', (channel, message) => {
    if (channel !== CHANNELS.PUSH_TOKEN_INVALID) return
    try {
      handlePushTokenInvalid(notificationRepository, message)
    } catch (error) {
      console.error(`[PushTokenSubscriber] - failed to handle message: ${message}`, error)
    }
  })
}
