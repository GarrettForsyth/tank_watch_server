/*******************************************************************************
 * Filename: reportingStatusSubscriber.ts
 * Project: Tank Watch (Server)
 * Author: Garrett Forsyth
 * Date: December 9th 2026
 * Description: Listens for sensors that stop or resume reporting.
 *
 * The consumer publishes sensor:reporting-status when sensors go quiet or come
 * back. This adds the tank, device and sensor names plus the push token, then
 * requests a push notification, the same way breachSubscriber does.
 ******************************************************************************/
import { ReportingRepository } from "../repositories/ReportingRepository"
import { getSubscriber, getPublisher, CHANNELS, ReportingStatusChanged, ReportingStatusDispatch } from "@tankwatch/shared-infra"

function isReportingStatusChanged(value: unknown): value is ReportingStatusChanged {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return (
    typeof v['deviceId'] === 'string' &&
    (v['scope'] === 'device' || v['scope'] === 'sensor') &&
    (v['status'] === 'offline' || v['status'] === 'online') &&
    Array.isArray(v['romAddresses']) &&
    v['romAddresses'].length > 0 &&
    v['romAddresses'].every((r) => typeof r === 'string') &&
    typeof v['lastSeen'] === 'string'
  )
}

/* Returns the dispatch to publish, or null if the message is invalid or the sensors aren't set up */
export function buildDispatch(repository: ReportingRepository, message: string): ReportingStatusDispatch | null {
  let event: unknown
  try {
    event = JSON.parse(message)
  } catch {
    console.warn(`[ReportingStatusSubscriber] - dropping message that is not valid JSON: ${message}`)
    return null
  }
  if (!isReportingStatusChanged(event)) {
    console.warn(`[ReportingStatusSubscriber] - dropping message with invalid fields: ${message}`)
    return null
  }

  // Keep the event's order so the first sensor is predictable for device-wide alerts.
  const contexts = repository.getNotificationContexts(event.romAddresses)
  const first = event.romAddresses
    .map((rom) => contexts.find((c) => c.romAddress === rom))
    .find((c) => c !== undefined)
  if (!first) {
    console.log(`[ReportingStatusSubscriber] - no notification context (sensor not fully set up) for: ${message}`)
    return null
  }

  return {
    type: 'reporting_status',
    scope: event.scope,
    status: event.status,
    sensorId: String(first.sensorId),
    tankName: first.tankName,
    deviceName: first.deviceName ?? first.macAddress,
    sensorDisplayName: event.scope === 'sensor' ? (first.sensorDisplayName ?? first.sensorModel) : '',
    lastSeen: event.lastSeen,
    pushToken: first.pushToken,
  }
}

export function startReportingStatusSubscriber(repository: ReportingRepository) {
  const subscriber = getSubscriber()
  const publisher = getPublisher()

  subscriber.subscribe(CHANNELS.REPORTING_STATUS_CHANGED, (err) => {
    if (err) throw new Error(`Failed to subscribe to ${CHANNELS.REPORTING_STATUS_CHANGED}`)
  })

  // The subscriber connection is shared, so ignore other channels' messages.
  subscriber.on('message', async (channel, message) => {
    if (channel !== CHANNELS.REPORTING_STATUS_CHANGED) return
    try {
      const dispatch = buildDispatch(repository, message)
      if (dispatch) await publisher.publish(CHANNELS.NOTIFICATION_DISPATCH, JSON.stringify(dispatch))
    } catch (error) {
      console.error(`[ReportingStatusSubscriber] - failed to handle message: ${message}`, error)
    }
  })
}
