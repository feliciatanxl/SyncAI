import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, apiRequest, parseRetryAfterMs, resetSseStreams, subscribeSseStream } from './api.js'
import { HTTP, HTTP_STATUSES, categoryOf, getStatus, isError } from './httpStatus.js'

describe('httpStatus', () => {
  it('lists every code once, in the right category, with a message', () => {
    const codes = HTTP_STATUSES.map((s) => s.code)
    expect(new Set(codes).size).toBe(codes.length)
    for (const s of HTTP_STATUSES) {
      expect(s.category).toBe(categoryOf(s.code))
      expect(s.message).toBeTruthy()
    }
    expect(codes).toEqual(expect.arrayContaining([100, 200, 201, 204, 301, 304, 400, 401, 403, 404, 409, 422, 429, 500, 502, 503, 504, 511]))
  })

  it('exposes named constants', () => {
    expect(HTTP.OK).toBe(200)
    expect(HTTP.NOT_FOUND).toBe(404)
    expect(HTTP.I_M_A_TEAPOT).toBe(418)
    expect(HTTP.TOO_MANY_REQUESTS).toBe(429)
    expect(HTTP.SERVICE_UNAVAILABLE).toBe(503)
  })

  it('falls back to the category for unlisted codes and rejects nonsense', () => {
    expect(getStatus('404').title).toBe('Not Found')
    expect(getStatus(499).category).toBe('clientError')
    expect(getStatus(599)).toMatchObject({ code: 599, category: 'serverError' })
    expect(getStatus(42)).toBeNull()
    expect(getStatus('abc')).toBeNull()
    expect(isError(404)).toBe(true)
    expect(isError(304)).toBe(false)
  })
})

describe('apiRequest', () => {
  afterEach(() => vi.unstubAllGlobals())

  const respond = (status, body, type = 'application/json') =>
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': type } })))

  it('returns parsed JSON and null for 204', async () => {
    respond(200, { ok: true })
    await expect(apiRequest('/tasks')).resolves.toEqual({ ok: true })
    respond(204)
    await expect(apiRequest('/tasks/1', { method: 'DELETE' })).resolves.toBeNull()
  })

  it('throws ApiError with status info, preferring the server message', async () => {
    respond(403, { message: 'Supervisors only' })
    const err = await apiRequest('/team').catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(403)
    expect(err.info.title).toBe('Forbidden')
    expect(err.message).toBe('Supervisors only')

    respond(503, undefined)
    const down = await apiRequest('/tasks').catch((e) => e)
    expect(down.message).toMatch(/temporarily unavailable/)
  })

  it('reports a network failure as status 0 and sends the bearer token', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    const err = await apiRequest('/tasks', { retries: 0 }).catch((e) => e)
    expect(err.status).toBe(0)
    expect(err.info.category).toBe('network')

    respond(200, [])
    await apiRequest('/tasks', { getToken: async () => 'abc' })
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer abc')
  })

  it('parses Retry-After and RateLimit headers, retries safe GET reads cleanly within budget, and never retries mutations', async () => {
    expect(parseRetryAfterMs(new Headers({ 'Retry-After': '12' }))).toBe(12_000)
    expect(parseRetryAfterMs(new Headers({ RateLimit: '"1-in-1min"; r=0; t=8' }))).toBe(8_000)

    const getFetch = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Slow down' }), {
        status: 429,
        headers: { 'content-type': 'application/json', 'retry-after': '0' },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }))
    vi.stubGlobal('fetch', getFetch)
    await expect(apiRequest('/cases', { retryDelays: [5, 10] })).resolves.toEqual({ ok: true })
    expect(getFetch).toHaveBeenCalledTimes(2)

    // Long Retry-After (60s) must fail immediately with metadata instead of sleeping inside the request.
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ message: 'Too many requests' }), {
      status: 429,
      headers: { 'content-type': 'application/json', 'retry-after': '60' },
    })))
    const rateErr = await apiRequest('/cases', { maxRetryWaitMs: 5_000 }).catch((e) => e)
    expect(rateErr.status).toBe(429)
    expect(rateErr.retryAfterMs).toBe(60_000)
    expect(rateErr.retryAfterSeconds).toBe(60)

    // Mutations must never auto-retry on 503.
    const postFetch = vi.fn(async () => new Response(JSON.stringify({ message: 'Busy' }), {
      status: 503,
      headers: { 'content-type': 'application/json' },
    }))
    vi.stubGlobal('fetch', postFetch)
    await expect(apiRequest('/cases', { method: 'POST', body: { a: 1 } })).rejects.toThrow(/Busy/)
    expect(postFetch).toHaveBeenCalledTimes(1)
  })
})

describe('subscribeSseStream multiplexing', () => {
  afterEach(() => {
    resetSseStreams()
    vi.unstubAllGlobals()
  })

  it('reuses a single SSE connection across portal navigation subscribers and closes cleanly on last unmount', async () => {
    let controllerRef = null
    let openCount = 0
    const abortCalls = []
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      openCount++
      init?.signal?.addEventListener('abort', () => abortCalls.push(openCount))
      const stream = new ReadableStream({
        start(ctrl) {
          controllerRef = ctrl
          ctrl.enqueue(new TextEncoder().encode('event: connected\ndata: {"ok":true}\n\n'))
        },
      })
      return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } })
    }))

    const eventsA = []
    const statusesA = []
    const unsubA = subscribeSseStream('/whatsapp/stream', {
      getToken: async () => 'tok-1',
      onEvent: (d) => eventsA.push(d),
      onStatusChange: (s) => statusesA.push(s),
    })

    await vi.waitFor(() => expect(statusesA).toContain('connected'))
    expect(openCount).toBe(1)

    const eventsB = []
    const statusesB = []
    const unsubB = subscribeSseStream('/whatsapp/stream', {
      getToken: async () => 'tok-1',
      onEvent: (d) => eventsB.push(d),
      onStatusChange: (s) => statusesB.push(s),
    })
    expect(openCount).toBe(1)
    expect(statusesB).toContain('connected')

    controllerRef.enqueue(new TextEncoder().encode('event: message\ndata: {"caseId":"c1"}\n\n'))
    await vi.waitFor(() => {
      expect(eventsA).toEqual([{ caseId: 'c1' }])
      expect(eventsB).toEqual([{ caseId: 'c1' }])
    })

    // Navigating away unmounts subscriber B without closing subscriber A's stream.
    unsubB()
    expect(abortCalls).toEqual([])
    expect(openCount).toBe(1)

    // Unmounting final subscriber closes the shared connection cleanly.
    unsubA()
    expect(abortCalls).toEqual([1])
  })
})
