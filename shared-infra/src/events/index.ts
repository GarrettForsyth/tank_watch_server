/*******************************************************************************
 * Filename: events/index.ts
 * Project: Tank Watch (Server)
 * Author: Garrett Forsyth
 * Date: May 24th 2026
 * Description: Event types published to Redis
 ******************************************************************************/

export enum BreachType {
  Min = 'min',
  Max = 'max'
}

/* When reading value is detcted outside the sensor config's threshold */
  export type SensorBreach = {
  romAddress: string
  measurementType: string
  value: number
  breachType: BreachType
}

/* When the sensor config is updated  */
  export type SensorConfigUpdated = {
  romAddress: string
  notificationsEnabled: boolean
  minValue: number | null
  maxValue: number | null
}

/* When a notification for a sensor breach is requested */
export type SensorBreachDispatch = {
  type: 'sensor_breach'
  sensorId: string
  tankName: string
  sensorDisplayName: string
  value: number
  measurementType: string
  breachType: BreachType
  pushToken: string
}

/*
 * Whether sensors are sending readings.
 *  - offline: no reading for longer than the threshold
 *  - online: reporting again after being offline
 */
export type ReportingStatus = 'offline' | 'online'

/*
 * What a reporting status change covers.
 *  - device: every known sensor on the device changed together (e.g. the ESP32 lost power)
 *  - sensor: a single sensor changed while others on its device did not (e.g. a probe was unplugged)
 */
export type ReportingScope = 'device' | 'sensor'

/* When sensors stop or resume reporting. Published by the consumer. */
export type ReportingStatusChanged = {
  deviceId: string           // MAC address without colons, as in the MQTT topic
  scope: ReportingScope
  status: ReportingStatus
  romAddresses: string[]     // Sensors affected; exactly one when scope is 'sensor'
  lastSeen: string           // ISO time of the most recent reading among the affected sensors
}

/* When a notification for a reporting status change is requested */
export type ReportingStatusDispatch = {
  type: 'reporting_status'
  scope: ReportingScope
  status: ReportingStatus
  sensorId: string           // Sensor to open on tap; for scope 'device', the first affected sensor
  tankName: string
  deviceName: string
  sensorDisplayName: string  // Empty for scope 'device'
  lastSeen: string           // ISO time
  pushToken: string
}

/* Discriminated union to support different notification types */
export type NotificationDispatch = SensorBreachDispatch | ReportingStatusDispatch

/* When FCM reports a push token as unregistered or invalid, so it can be removed */
export type PushTokenInvalid = {
  token: string
}

