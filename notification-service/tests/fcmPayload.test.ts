/*******************************************************************************
 * Filename: fcmPayload.test.ts
 * Project: Tank Watch (Server)
 * Author: Garrett Forsyth
 * Date: December 9th 2026
 * Description: Pins the FCM data payload the Android app reads.
 ******************************************************************************/
import { describe, it, expect } from 'vitest'
import { BreachType } from '@tankwatch/shared-infra'
import { toFcmData } from '../src/services/fcmPayload'

describe('toFcmData', () => {
  it('builds the threshold breach payload', () => {
    expect(toFcmData({
      type: 'sensor_breach', sensorId: '42', tankName: 'Reef', sensorDisplayName: 'Heater probe',
      value: 29.5, measurementType: 'temperature', breachType: BreachType.Max, pushToken: 'token-abc',
    })).toEqual({
      type: 'notification_threshold_breach', sensorId: '42', tankName: 'Reef',
      sensorDisplayName: 'Heater probe', value: '29.5', measurementType: 'temperature', breach: 'max',
    })
  })

  it('builds the reporting status payload', () => {
    expect(toFcmData({
      type: 'reporting_status', scope: 'sensor', status: 'offline', sensorId: '42', tankName: 'Reef',
      deviceName: 'Reef controller', sensorDisplayName: 'Heater probe',
      lastSeen: '2026-12-09T11:49:00.000Z', pushToken: 'token-abc',
    })).toEqual({
      type: 'notification_reporting_status', scope: 'sensor', status: 'offline', sensorId: '42',
      tankName: 'Reef', deviceName: 'Reef controller', sensorDisplayName: 'Heater probe',
      lastSeen: '2026-12-09T11:49:00.000Z',
    })
  })
})
