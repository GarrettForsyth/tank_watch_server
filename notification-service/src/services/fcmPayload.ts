/*******************************************************************************
 * Filename: fcmPayload.ts
 * Project: Tank Watch (Server)
 * Author: Garrett Forsyth
 * Date: December 9th 2026
 * Description: Builds the FCM data payload for each notification type.
 *
 * This is a contract with the Android app (TankWatchNotificationManager):
 * messages are data-only and every value must be a string. Change both sides
 * together.
 ******************************************************************************/
import { NotificationDispatch } from '@tankwatch/shared-infra';

export function toFcmData(dispatch: NotificationDispatch): Record<string, string> {
  switch (dispatch.type) {
    case 'sensor_breach':
      return {
        type: 'notification_threshold_breach',
        sensorId: dispatch.sensorId,
        tankName: dispatch.tankName,
        sensorDisplayName: dispatch.sensorDisplayName,
        value: String(dispatch.value),
        measurementType: dispatch.measurementType,
        breach: dispatch.breachType.toString(),
      };
    case 'reporting_status':
      return {
        type: 'notification_reporting_status',
        scope: dispatch.scope,
        status: dispatch.status,
        sensorId: dispatch.sensorId,
        tankName: dispatch.tankName,
        deviceName: dispatch.deviceName,
        sensorDisplayName: dispatch.sensorDisplayName,
        lastSeen: dispatch.lastSeen,
      };
  }
}
