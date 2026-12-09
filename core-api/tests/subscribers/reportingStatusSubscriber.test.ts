/*******************************************************************************
 * Filename: reportingStatusSubscriber.test.ts
 * Project: Tank Watch (Server)
 * Author: Garrett Forsyth
 * Date: December 9th 2026
 * Description: Tests for turning reporting status events into notifications.
 ******************************************************************************/
import { vi, beforeAll, beforeEach, afterEach, describe, it, expect } from 'vitest'

vi.mock('../../src/db', async () => {
  const { db } = await import('../helpers/testDb')
  return { db }
})

import { sqlite, db } from '../helpers/testDb'
import { pushTokens, sensors, devices } from '../../src/db/schema'
import { eq } from 'drizzle-orm'
import { seedBaseFixture, BaseFixture } from '../helpers/fixtures'
import { ReportingRepository } from '../../src/repositories/ReportingRepository'
import { buildDispatch } from '../../src/subscribers/reportingStatusSubscriber'

const repository = new ReportingRepository()
const LAST_SEEN = '2026-12-09T11:49:00.000Z'
let fixture: BaseFixture

function event(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    deviceId: '001122334455', scope: 'sensor', status: 'offline',
    romAddresses: [fixture.romAddress], lastSeen: LAST_SEEN, ...overrides,
  })
}

beforeAll(() => { fixture = seedBaseFixture() })
beforeEach(() => {
  sqlite.exec('BEGIN')
  db.delete(pushTokens).run()
  db.insert(pushTokens).values({ userId: fixture.userId, token: 'token-abc' }).run()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => { sqlite.exec('ROLLBACK') })

describe('buildDispatch', () => {
  it('builds a sensor dispatch, falling back to the model and MAC for missing names', () => {
    expect(buildDispatch(repository, event())).toEqual({
      type: 'reporting_status',
      scope: 'sensor',
      status: 'offline',
      sensorId: String(fixture.sensorId),
      tankName: 'Test Tank',
      deviceName: '00:11:22:33:44:55',
      sensorDisplayName: 'DS18B20',
      lastSeen: LAST_SEEN,
      pushToken: 'token-abc',
    })
  })

  it('uses the display names when set', () => {
    db.update(sensors).set({ displayName: 'Heater probe' }).where(eq(sensors.id, fixture.sensorId)).run()
    db.update(devices).set({ name: 'Reef controller' }).where(eq(devices.id, fixture.deviceId)).run()

    expect(buildDispatch(repository, event())).toMatchObject({
      sensorDisplayName: 'Heater probe', deviceName: 'Reef controller',
    })
  })

  it('leaves the sensor name empty and opens the first known sensor for a device dispatch', () => {
    const dispatch = buildDispatch(repository, event({
      scope: 'device', status: 'online', romAddresses: ['unknown-rom', fixture.romAddress],
    }))

    expect(dispatch).toMatchObject({
      scope: 'device', status: 'online', sensorId: String(fixture.sensorId), sensorDisplayName: '',
    })
  })

  it('returns null when no sensor is set up', () => {
    expect(buildDispatch(repository, event({ romAddresses: ['unknown-rom'] }))).toBeNull()
  })

  it('returns null when the user has no push token', () => {
    db.delete(pushTokens).run()
    expect(buildDispatch(repository, event())).toBeNull()
  })

  it.each([
    ['invalid JSON', '{not json'],
    ['JSON null', 'null'],
    ['an unknown status', null, { status: 'sleeping' }],
    ['an unknown scope', null, { scope: 'tank' }],
    ['no romAddresses', null, { romAddresses: [] }],
    ['a missing lastSeen', null, { lastSeen: undefined }],
  ])('returns null for %s', (_label, raw, overrides) => {
    expect(buildDispatch(repository, raw ?? event(overrides ?? {}))).toBeNull()
  })
})
