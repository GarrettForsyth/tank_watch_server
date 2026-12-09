/*******************************************************************************
 * Filename: configCache.ts
 * Project: Tank Watch (Server)
 * Author: Garrett Forsyth
 * Date: May 24th 2026
 * Description: A cache for sensor configurations.
 *
 * The consumer needs to know up to date data on the sensor configuration 
 * thresholds. To avoid hitting the database too much, a cache is kept and
 * updated when configuration updates are recived on redis.
 *
 * core-api's sensor:config-updated event carries the full saved config, so the
 * cache is updated straight from it with no HTTP call. A sensor is only fetched
 * over HTTP the first time it's seen.
 ******************************************************************************/
import { SensorConfigUpdated } from '@tankwatch/shared-infra';

export type CachedSensorConfig = {
  notificationsEnabled: boolean
  minValue: number | null
  maxValue: number | null
}

const cache = new Map<string, CachedSensorConfig>()
const CORE_API_URL = process.env.CORE_SERVICE ?? ""

// Bumped on every update event, so a fetch that started before an update
// can't overwrite the newer config when it finishes.
const updateCount = new Map<string, number>()

// Called on every reading — hits cache first, falls back to HTTP (rarely expect to hit HTTP after start)
export async function getConfig(romAddress: string): Promise<CachedSensorConfig | null> {
  const cached = cache.get(romAddress)

  if (cached) return cached

  const countAtStart = updateCount.get(romAddress) ?? 0
  try {
    const res = await fetch(`${CORE_API_URL}/internal/sensors/config?romAddress=${encodeURIComponent(romAddress)}`)
    if (res.status === 404) {
      console.warn(`[configCache] config not found for ${romAddress}`)
      return null
    } 
    if (!res.ok) throw new Error(`Config fetch failed for ${romAddress}: ${res.status}`)

    const config: CachedSensorConfig = await res.json()
    if ((updateCount.get(romAddress) ?? 0) !== countAtStart) {
      // An update event arrived mid-fetch; it's newer than this response.
      return cache.get(romAddress) ?? config
    }
    cache.set(romAddress, config)
    return config
  } catch (err) {
    console.warn(`[configCache] core-api unreachable, skipping evaluation for ${romAddress}:`, err)
    return null
  }
}

function isNumberOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value))
}

export function isSensorConfigUpdated(value: unknown): value is SensorConfigUpdated {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return (
    typeof v['romAddress'] === 'string' && v['romAddress'].length > 0 &&
    typeof v['notificationsEnabled'] === 'boolean' &&
    isNumberOrNull(v['minValue']) &&
    isNumberOrNull(v['maxValue'])
  )
}

// Called when sensor:config-updated arrives — fat event, no HTTP needed
export function updateConfig(event: SensorConfigUpdated): void {
  updateCount.set(event.romAddress, (updateCount.get(event.romAddress) ?? 0) + 1)
  cache.set(event.romAddress, {
    notificationsEnabled: event.notificationsEnabled,
    minValue: event.minValue,
    maxValue: event.maxValue,
  })
}

/*
 * Handles a raw sensor:config-updated message. Returns the sensor it updated,
 * or null if the message was dropped. Never throws.
 */
export function handleConfigUpdatedMessage(message: string): string | null {
  let event: unknown
  try {
    event = JSON.parse(message)
  } catch {
    console.warn('[configCache] dropping config-updated message that is not valid JSON:', message)
    return null
  }
  if (!isSensorConfigUpdated(event)) {
    console.warn('[configCache] dropping config-updated message with invalid fields:', message)
    return null
  }
  updateConfig(event)
  return event.romAddress
}

/* For tests only */
export function clearCache(): void {
  cache.clear()
  updateCount.clear()
}
