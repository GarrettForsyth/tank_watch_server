/*******************************************************************************
 * Filename: reportingStatus.test.ts
 * Project: Tank Watch (Server)
 * Author: Garrett Forsyth
 * Date: December 9th 2026
 * Description: Tests for detecting sensors that stop or resume reporting.
 ******************************************************************************/
import { describe, it, expect, afterEach } from 'vitest'
import { computeTransitions, getThresholdMs, SensorSnapshot } from '../src/services/reportingStatus'

const MIN = 60 * 1000
const THRESHOLD = 10 * MIN
const NOW = Date.parse('2026-12-09T12:00:00Z')

function sensor(romAddress: string, minutesAgo: number, deviceId = 'dev1'): SensorSnapshot {
  return { romAddress, deviceId, lastSeenMs: NOW - minutesAgo * MIN }
}

function run(sensors: SensorSnapshot[], offline: string[] = []) {
  return computeTransitions(sensors, new Set(offline), NOW, THRESHOLD)
}

describe('computeTransitions', () => {
  it('reports nothing when every sensor is recent', () => {
    const result = run([sensor('a', 1), sensor('b', 2)])
    expect(result).toEqual({ events: [], wentOffline: [], cameOnline: [] })
  })

  it('does not count a sensor exactly at the threshold as offline', () => {
    expect(run([sensor('a', 10)]).events).toEqual([])
  })

  it('sends one sensor event when one probe on a device goes quiet', () => {
    const result = run([sensor('a', 11), sensor('b', 1)])

    expect(result.events).toEqual([{
      deviceId: 'dev1', scope: 'sensor', status: 'offline',
      romAddresses: ['a'], lastSeen: new Date(NOW - 11 * MIN).toISOString(),
    }])
    expect(result.wentOffline).toEqual(['a'])
  })

  it('sends one device event when every sensor on a device goes quiet together', () => {
    const result = run([sensor('a', 12), sensor('b', 11)])

    expect(result.events).toEqual([{
      deviceId: 'dev1', scope: 'device', status: 'offline',
      romAddresses: ['a', 'b'], lastSeen: new Date(NOW - 11 * MIN).toISOString(),
    }])
    expect(result.wentOffline).toEqual(['a', 'b'])
  })

  it('sends a device event when the last remaining sensor goes quiet', () => {
    const result = run([sensor('a', 30), sensor('b', 11)], ['a'])

    expect(result.events).toHaveLength(1)
    expect(result.events[0]).toMatchObject({ scope: 'device', status: 'offline', romAddresses: ['a', 'b'] })
    expect(result.wentOffline).toEqual(['b'])
  })

  it('treats a single-sensor device as a device', () => {
    expect(run([sensor('a', 11)]).events[0]).toMatchObject({ scope: 'device', status: 'offline' })
  })

  it('does not repeat an alert for a sensor already offline', () => {
    expect(run([sensor('a', 30), sensor('b', 1)], ['a']).events).toEqual([])
  })

  it('sends a sensor online event when one probe recovers', () => {
    const result = run([sensor('a', 0), sensor('b', 1)], ['a'])

    expect(result.events).toEqual([{
      deviceId: 'dev1', scope: 'sensor', status: 'online',
      romAddresses: ['a'], lastSeen: new Date(NOW).toISOString(),
    }])
    expect(result.cameOnline).toEqual(['a'])
  })

  it('sends one device online event when a whole device comes back', () => {
    const result = run([sensor('a', 0), sensor('b', 1)], ['a', 'b'])

    expect(result.events).toEqual([expect.objectContaining({
      scope: 'device', status: 'online', romAddresses: ['a', 'b'],
    })])
    expect(result.cameOnline).toEqual(['a', 'b'])
  })

  it('names probes that did not come back with their device', () => {
    const result = run([sensor('a', 0), sensor('b', 40)], ['a', 'b'])

    expect(result.events).toEqual([
      expect.objectContaining({ scope: 'device', status: 'online', romAddresses: ['a'] }),
      expect.objectContaining({ scope: 'sensor', status: 'offline', romAddresses: ['b'] }),
    ])
    // b was already marked offline, so its state doesn't change
    expect(result.wentOffline).toEqual([])
    expect(result.cameOnline).toEqual(['a'])
  })

  it('handles each device independently', () => {
    const result = run([
      sensor('a', 11, 'dev1'), sensor('b', 11, 'dev1'),
      sensor('c', 11, 'dev2'), sensor('d', 1, 'dev2'),
    ])

    expect(result.events).toEqual([
      expect.objectContaining({ deviceId: 'dev1', scope: 'device', status: 'offline' }),
      expect.objectContaining({ deviceId: 'dev2', scope: 'sensor', status: 'offline', romAddresses: ['c'] }),
    ])
  })
})

describe('getThresholdMs', () => {
  afterEach(() => { delete process.env.REPORTING_OFFLINE_THRESHOLD_MINUTES })

  it('defaults to 10 minutes', () => {
    expect(getThresholdMs()).toBe(10 * MIN)
  })

  it('reads the env var', () => {
    process.env.REPORTING_OFFLINE_THRESHOLD_MINUTES = '5'
    expect(getThresholdMs()).toBe(5 * MIN)
  })

  it.each(['0', '-3', 'abc'])('falls back to the default for %s', (value) => {
    process.env.REPORTING_OFFLINE_THRESHOLD_MINUTES = value
    expect(getThresholdMs()).toBe(10 * MIN)
  })
})
