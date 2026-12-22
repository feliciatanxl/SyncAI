import { afterEach, expect, it, vi } from 'vitest'
import { scheduleError, scheduleRequest } from './scheduleApi.js'

afterEach(() => vi.unstubAllGlobals())

it('distinguishes a gateway failure from a response served by the wrong frontend', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }))
    .mockResolvedValueOnce(new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }))
  vi.stubGlobal('fetch', fetch)
  await expect(scheduleRequest({ method: 'POST' }).catch(scheduleError)).resolves.toMatch(/SyncAI API gateway/)
  await expect(scheduleRequest({})).rejects.toThrow(/correct API/)
})

it('preserves the API’s actionable database message and accepts an empty draft lookup', async () => {
  const message = 'Ask an administrator to run the migrations.'
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ code: 'planning_schema_unavailable', message }, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ draft: null }))
  vi.stubGlobal('fetch', fetch)
  await expect(scheduleRequest({ method: 'POST' }).catch(scheduleError)).resolves.toBe(message)
  await expect(scheduleRequest({})).resolves.toEqual({ draft: null })
})
