/*******************************************************************************
 * Filename: configCache.test.ts
 * Project: Tank Watch (Server)
 * Author: Garrett Forsyth
 * Date: December 9th 2026
 * Description: Tests for the sensor config cache and config-updated events.
 ******************************************************************************/
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { getConfig, handleConfigUpdatedMessage, clearCache } from '../src/services/configCache'

const ROM = 'abc123'
const fetched = { notificationsEnabled: true, minValue: 20, maxValue: 26 }
const event = { romAddress: ROM, notificationsEnabled: false, minValue: 22, maxValue: 28 }

function okResponse(body: unknown) {
  return { ok: true, status: 200, json: async () => body } as Response
}

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  clearCache()
  fetchMock = vi.fn().mockResolvedValue(okResponse(fetched))
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('getConfig', () => {
  it('fetches once, then serves from the cache', async () => {
    expect(await getConfig(ROM)).toEqual(fetched)
    expect(await getConfig(ROM)).toEqual(fetched)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('returns null without caching when core-api has no config', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 404 } as Response)
    expect(await getConfig(ROM)).toBeNull()
  })

  it('returns null when core-api is unreachable', async () => {
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'))
    expect(await getConfig(ROM)).toBeNull()
  })
})

describe('handleConfigUpdatedMessage', () => {
  it('updates the cache from the payload without an HTTP call', async () => {
    expect(handleConfigUpdatedMessage(JSON.stringify(event))).toBe(ROM)

    expect(await getConfig(ROM)).toEqual({ notificationsEnabled: false, minValue: 22, maxValue: 28 })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('replaces a config that was already cached', async () => {
    await getConfig(ROM)
    handleConfigUpdatedMessage(JSON.stringify(event))

    expect(await getConfig(ROM)).toMatchObject({ minValue: 22, maxValue: 28 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('accepts cleared thresholds', async () => {
    handleConfigUpdatedMessage(JSON.stringify({ ...event, minValue: null, maxValue: null }))
    expect(await getConfig(ROM)).toMatchObject({ minValue: null, maxValue: null })
  })

  it('keeps an update that arrives while a fetch is in flight', async () => {
    let resolveFetch!: (r: Response) => void
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => { resolveFetch = resolve }))

    const pending = getConfig(ROM)
    handleConfigUpdatedMessage(JSON.stringify(event))
    resolveFetch(okResponse(fetched))

    expect(await pending).toMatchObject({ minValue: 22, maxValue: 28 })
    expect(await getConfig(ROM)).toMatchObject({ minValue: 22, maxValue: 28 })
  })

  it.each([
    ['invalid JSON', '{not json'],
    ['JSON null', 'null'],
    ['a missing romAddress', JSON.stringify({ ...event, romAddress: undefined })],
    ['a string threshold', JSON.stringify({ ...event, minValue: '22' })],
    ['a missing notificationsEnabled', JSON.stringify({ ...event, notificationsEnabled: undefined })],
  ])('drops %s without touching the cache', async (_label, message) => {
    expect(handleConfigUpdatedMessage(message)).toBeNull()
    expect(await getConfig(ROM)).toEqual(fetched)  // fetched, so nothing was cached
  })
})
