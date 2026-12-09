/*******************************************************************************
 * Filename: messageHandler.test.ts
 * Project: Tank Watch (Server)
 * Author: Garrett Forsyth
 * Date: December 9th 2026
 * Description: Tests for notification:dispatch message handling.
 ******************************************************************************/
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { BreachType, ReportingStatusDispatch, SensorBreachDispatch } from '@tankwatch/shared-infra'
import { handleMessage, parseDispatch, isStaleTokenError, MessageHandlerDeps } from '../src/services/messageHandler'

const validDispatch: SensorBreachDispatch = {
  type: 'sensor_breach',
  sensorId: '42',
  tankName: 'Reef',
  sensorDisplayName: 'Heater probe',
  value: 29.5,
  measurementType: 'temperature',
  breachType: BreachType.Max,
  pushToken: 'token-abc',
}

const reportingDispatch: ReportingStatusDispatch = {
  type: 'reporting_status',
  scope: 'device',
  status: 'offline',
  sensorId: '42',
  tankName: 'Reef',
  deviceName: 'Reef controller',
  sensorDisplayName: '',
  lastSeen: '2026-12-09T11:49:00.000Z',
  pushToken: 'token-abc',
}

function makeDeps(overrides: Partial<MessageHandlerDeps> = {}) {
  return {
    isOnCooldown: vi.fn<MessageHandlerDeps['isOnCooldown']>().mockResolvedValue(false),
    setCooldown: vi.fn<MessageHandlerDeps['setCooldown']>().mockResolvedValue(undefined),
    sendNotification: vi.fn<MessageHandlerDeps['sendNotification']>().mockResolvedValue(undefined),
    reportInvalidToken: vi.fn<MessageHandlerDeps['reportInvalidToken']>().mockResolvedValue(undefined),
    ...overrides,
  }
}

function fcmError(code: string): Error {
  return Object.assign(new Error(code), { code })
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('parseDispatch', () => {
  it('returns a valid sensor_breach dispatch', () => {
    expect(parseDispatch(JSON.stringify(validDispatch))).toEqual(validDispatch)
  })

  it('returns a valid reporting_status dispatch', () => {
    expect(parseDispatch(JSON.stringify(reportingDispatch))).toEqual(reportingDispatch)
  })

  it.each([
    ['an unknown status', { status: 'sleeping' }],
    ['an unknown scope', { scope: 'tank' }],
    ['a missing lastSeen', { lastSeen: undefined }],
    ['a missing deviceName', { deviceName: undefined }],
  ])('returns null for a reporting_status dispatch with %s', (_label, overrides) => {
    expect(parseDispatch(JSON.stringify({ ...reportingDispatch, ...overrides }))).toBeNull()
  })

  it.each([
    ['invalid JSON', '{not json'],
    ['an empty string', ''],
    ['JSON null', 'null'],
    ['a JSON number', '42'],
    ['a JSON array', '[]'],
    ['an unknown type', JSON.stringify({ ...validDispatch, type: 'device_offline' })],
    ['a missing type', JSON.stringify({ ...validDispatch, type: undefined })],
    ['a missing pushToken', JSON.stringify({ ...validDispatch, pushToken: undefined })],
    ['an empty pushToken', JSON.stringify({ ...validDispatch, pushToken: '' })],
    ['a missing sensorId', JSON.stringify({ ...validDispatch, sensorId: undefined })],
    ['a numeric sensorId', JSON.stringify({ ...validDispatch, sensorId: 42 })],
    ['a string value', JSON.stringify({ ...validDispatch, value: '29.5' })],
    ['an unknown breachType', JSON.stringify({ ...validDispatch, breachType: 'sideways' })],
  ])('returns null for %s', (_label, message) => {
    expect(parseDispatch(message)).toBeNull()
  })
})

describe('handleMessage', () => {
  it('sends the notification and sets the cooldown when not on cooldown', async () => {
    const deps = makeDeps()
    await handleMessage(JSON.stringify(validDispatch), deps)

    expect(deps.isOnCooldown).toHaveBeenCalledWith('42', BreachType.Max)
    expect(deps.sendNotification).toHaveBeenCalledWith(validDispatch)
    expect(deps.setCooldown).toHaveBeenCalledWith('42', BreachType.Max)
  })

  it('does not send when the sensor is on cooldown', async () => {
    const deps = makeDeps({ isOnCooldown: vi.fn().mockResolvedValue(true) })
    await handleMessage(JSON.stringify(validDispatch), deps)

    expect(deps.sendNotification).not.toHaveBeenCalled()
    expect(deps.setCooldown).not.toHaveBeenCalled()
  })

  it('resolves and calls nothing for a malformed message', async () => {
    const deps = makeDeps()
    await expect(handleMessage('{not json', deps)).resolves.toBeUndefined()

    expect(deps.isOnCooldown).not.toHaveBeenCalled()
    expect(deps.sendNotification).not.toHaveBeenCalled()
  })

  it('resolves and skips sending when the cooldown check fails', async () => {
    const deps = makeDeps({ isOnCooldown: vi.fn().mockRejectedValue(new Error('redis down')) })
    await expect(handleMessage(JSON.stringify(validDispatch), deps)).resolves.toBeUndefined()

    expect(deps.sendNotification).not.toHaveBeenCalled()
    expect(deps.setCooldown).not.toHaveBeenCalled()
  })

  it('resolves and does not set the cooldown when sending fails', async () => {
    const deps = makeDeps({ sendNotification: vi.fn().mockRejectedValue(new Error('fcm error')) })
    await expect(handleMessage(JSON.stringify(validDispatch), deps)).resolves.toBeUndefined()

    expect(deps.setCooldown).not.toHaveBeenCalled()
  })

  it.each([
    'messaging/registration-token-not-registered',
    'messaging/invalid-registration-token',
  ])('reports the push token as invalid when FCM fails with %s', async (code) => {
    const deps = makeDeps({ sendNotification: vi.fn().mockRejectedValue(fcmError(code)) })
    await handleMessage(JSON.stringify(validDispatch), deps)

    expect(deps.reportInvalidToken).toHaveBeenCalledWith('token-abc')
    expect(deps.setCooldown).not.toHaveBeenCalled()
  })

  it('does not report the token for other FCM errors', async () => {
    const deps = makeDeps({ sendNotification: vi.fn().mockRejectedValue(fcmError('messaging/internal-error')) })
    await handleMessage(JSON.stringify(validDispatch), deps)

    expect(deps.reportInvalidToken).not.toHaveBeenCalled()
  })

  it('resolves when reporting an invalid token fails', async () => {
    const deps = makeDeps({
      sendNotification: vi.fn().mockRejectedValue(fcmError('messaging/registration-token-not-registered')),
      reportInvalidToken: vi.fn().mockRejectedValue(new Error('redis down')),
    })
    await expect(handleMessage(JSON.stringify(validDispatch), deps)).resolves.toBeUndefined()
  })

  it('resolves when setting the cooldown fails after a successful send', async () => {
    const deps = makeDeps({ setCooldown: vi.fn().mockRejectedValue(new Error('redis down')) })
    await expect(handleMessage(JSON.stringify(validDispatch), deps)).resolves.toBeUndefined()

    expect(deps.sendNotification).toHaveBeenCalledOnce()
  })
})

describe('isStaleTokenError', () => {
  it.each([
    [null, false],
    [new Error('plain'), false],
    [{ code: 'messaging/invalid-argument' }, false],
    [{ code: 'messaging/registration-token-not-registered' }, true],
  ])('%o -> %s', (error, expected) => {
    expect(isStaleTokenError(error)).toBe(expected)
  })
})

describe('handleMessage (reporting_status)', () => {
  it('sends without checking or setting a cooldown', async () => {
    const deps = makeDeps({ isOnCooldown: vi.fn().mockResolvedValue(true) })
    await handleMessage(JSON.stringify(reportingDispatch), deps)

    expect(deps.sendNotification).toHaveBeenCalledWith(reportingDispatch)
    expect(deps.isOnCooldown).not.toHaveBeenCalled()
    expect(deps.setCooldown).not.toHaveBeenCalled()
  })

  it('reports a stale push token', async () => {
    const deps = makeDeps({
      sendNotification: vi.fn().mockRejectedValue(fcmError('messaging/registration-token-not-registered')),
    })
    await handleMessage(JSON.stringify(reportingDispatch), deps)

    expect(deps.reportInvalidToken).toHaveBeenCalledWith('token-abc')
  })
})
