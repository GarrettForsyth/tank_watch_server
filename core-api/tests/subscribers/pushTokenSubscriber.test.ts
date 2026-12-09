/*******************************************************************************
 * Filename: pushTokenSubscriber.test.ts
 * Project: Tank Watch (Server)
 * Author: Garrett Forsyth
 * Date: December 9th 2026
 * Description: Tests for removing push tokens FCM reports as invalid.
 ******************************************************************************/
import { vi, beforeAll, beforeEach, afterEach, describe, it, expect } from 'vitest'

vi.mock('../../src/db', async () => {
  const { db } = await import('../helpers/testDb')
  return { db }
})

import { sqlite, db } from '../helpers/testDb'
import { pushTokens } from '../../src/db/schema'
import { seedBaseFixture } from '../helpers/fixtures'
import { NotificationRepository } from '../../src/repositories/NotificationRepository'
import { handlePushTokenInvalid } from '../../src/subscribers/pushTokenSubscriber'

const repository = new NotificationRepository()

beforeAll(() => { seedBaseFixture() })
beforeEach(() => {
  sqlite.exec('BEGIN')
  db.delete(pushTokens).run()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => { sqlite.exec('ROLLBACK') })

describe('handlePushTokenInvalid', () => {
  it('deletes the row holding the reported token', () => {
    repository.upsertToken('stale-token', 1)

    handlePushTokenInvalid(repository, JSON.stringify({ token: 'stale-token' }))

    expect(db.select().from(pushTokens).all()).toHaveLength(0)
  })

  it('keeps the row when the user has refreshed to a different token since', () => {
    repository.upsertToken('fresh-token', 1)

    handlePushTokenInvalid(repository, JSON.stringify({ token: 'stale-token' }))

    const rows = db.select().from(pushTokens).all()
    expect(rows).toHaveLength(1)
    expect(rows[0]!.token).toBe('fresh-token')
  })

  it.each([
    ['invalid JSON', '{not json'],
    ['JSON null', 'null'],
    ['a missing token', '{}'],
    ['an empty token', JSON.stringify({ token: '' })],
  ])('ignores %s without throwing', (_label, message) => {
    repository.upsertToken('fresh-token', 1)

    expect(() => handlePushTokenInvalid(repository, message)).not.toThrow()
    expect(db.select().from(pushTokens).all()).toHaveLength(1)
  })
})
