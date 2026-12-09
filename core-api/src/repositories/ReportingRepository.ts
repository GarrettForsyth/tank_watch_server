/*******************************************************************************
 * Filename: ReportingRepository.ts
 * Project: Tank Watch (Server)
 * Author: Garrett Forsyth
 * Date: December 9th 2026
 * Description: Repository for building reporting status notifications.
 ******************************************************************************/
import { db } from '../db'
import { eq, inArray } from 'drizzle-orm'
import { sensors, devices, tanks, users, pushTokens } from '../db/schema'

export type ReportingNotificationContext = {
  sensorId: number
  romAddress: string
  sensorDisplayName: string | null
  sensorModel: string
  deviceName: string | null
  macAddress: string
  tankName: string
  pushToken: string
}

export class ReportingRepository {

  // Like BreachRepository, sensors missing any link in the chain
  // sensor -> device -> tank -> user -> push token are left out.
  getNotificationContexts(romAddresses: string[]): ReportingNotificationContext[] {
    if (romAddresses.length === 0) return []
    return db
      .select({
        sensorId: sensors.id,
        romAddress: sensors.romAddress,
        sensorDisplayName: sensors.displayName,
        sensorModel: sensors.model,
        deviceName: devices.name,
        macAddress: devices.macAddress,
        tankName: tanks.name,
        pushToken: pushTokens.token,
      })
      .from(sensors)
      .innerJoin(devices, eq(sensors.deviceId, devices.id))
      .innerJoin(tanks, eq(devices.tankId, tanks.id))
      .innerJoin(users, eq(tanks.userId, users.id))
      .innerJoin(pushTokens, eq(users.id, pushTokens.userId))
      .where(inArray(sensors.romAddress, romAddresses))
      .all()
  }
}
