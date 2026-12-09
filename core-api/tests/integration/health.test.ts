/*******************************************************************************
 * Filename: health.test.ts
 * Project: Tank Watch (Server)
 * Author: Garrett Forsyth
 * Date: December 9th 2026
 * Description: Tests for the /health endpoint used by the Docker healthcheck.
 ******************************************************************************/
import { vi, describe, it, expect, afterEach } from 'vitest'

vi.mock('../../src/db', async () => {
  const { db } = await import('../helpers/testDb')
  return { db }
})

vi.mock('@tankwatch/shared-infra', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tankwatch/shared-infra')>()
  return {
    ...actual,
    getPublisher: () => ({ publish: vi.fn().mockResolvedValue('0') }),
    getSubscriber: () => ({ subscribe: vi.fn(), on: vi.fn() }),
  }
})

import request from 'supertest'
import { db } from '../helpers/testDb'
import { app } from '../../src/app'

afterEach(() => { vi.restoreAllMocks() })

describe('GET /health', () => {
  it('returns 200 when SQLite answers', async () => {
    const res = await request(app).get('/health')

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ status: 'ok' })
  })

  it('returns 503 when SQLite fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(db, 'get').mockImplementation(() => { throw new Error('database is locked') })

    const res = await request(app).get('/health')

    expect(res.status).toBe(503)
    expect(res.body).toEqual({ status: 'unavailable' })
  })
})
