import { getStatus, NETWORK_ERROR } from './httpStatus.js'

const BASE_URL = (import.meta.env?.VITE_API_BASE_URL || '/api').replace(/\/$/, '')
const RETRYABLE_READ_STATUSES = new Set([429, 502, 503, 504])
const DEFAULT_READ_RETRY_DELAYS_MS = [250, 750]
const MAX_INLINE_RETRY_WAIT_MS = 5_000

// Parses `Retry-After` (seconds or HTTP date) or draft IETF `RateLimit` `t=<sec>` into milliseconds.
export function parseRetryAfterMs(headers, now = Date.now()) {
  const retryAfter = headers?.get?.('retry-after')
  if (typeof retryAfter === 'string' && retryAfter.trim()) {
    const trimmed = retryAfter.trim()
    if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000
    const parsedAt = Date.parse(trimmed)
    if (Number.isFinite(parsedAt)) return Math.max(0, parsedAt - now)
  }
  const rateLimit = headers?.get?.('ratelimit')
  if (typeof rateLimit === 'string') {
    const match = rateLimit.match(/(?:^|[;,\s])t=(\d+)/i)
    if (match) return Number(match[1]) * 1000
  }
  return null
}

function abortableSleep(ms, signal) {
  if (ms <= 0) return Promise.resolve()
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    function onAbort() {
      clearTimeout(timer)
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export class ApiError extends Error {
  constructor(status, body, { retryAfterMs = null } = {}) {
    const info = status === 0 ? NETWORK_ERROR : getStatus(status) ?? { ...NETWORK_ERROR, code: status }
    super(body?.message || info.message)
    this.name = 'ApiError'
    this.status = status
    this.info = info
    this.body = body
    this.retryAfterMs = retryAfterMs
    this.retryAfterSeconds = retryAfterMs != null && retryAfterMs > 0 ? Math.max(1, Math.ceil(retryAfterMs / 1000)) : null
  }
}

// Calls the SyncAI API. Resolves with the parsed body (null for 204), or throws ApiError.
// `getToken` is an async function returning an Entra access token, passed in by the caller.
// Safe idempotent reads (GET/HEAD) apply bounded retries on transient 502/503/504, network timeouts, or short
// Retry-After 429 responses; mutations are never automatically retried.
export async function apiRequest(
  path,
  {
    method = 'GET',
    body,
    getToken,
    signal,
    timeoutMs = 25_000,
    retries,
    retryDelays = DEFAULT_READ_RETRY_DELAYS_MS,
    maxRetryWaitMs = MAX_INLINE_RETRY_WAIT_MS,
  } = {},
) {
  const normalizedMethod = String(method || 'GET').toUpperCase()
  const safeRead = normalizedMethod === 'GET' || normalizedMethod === 'HEAD'
  const maxRetries = typeof retries === 'number' ? Math.max(0, retries) : (safeRead ? retryDelays.length : 0)
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const headers = { Accept: 'application/json' }
    if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json'
    if (getToken) headers.Authorization = `Bearer ${await getToken()}`

    const ctrl = new AbortController()
    let timedOut = false
    const onParentAbort = () => ctrl.abort()
    if (signal) {
      if (signal.aborted) ctrl.abort()
      else signal.addEventListener('abort', onParentAbort, { once: true })
    }
    const timer = timeoutMs > 0 ? setTimeout(() => { timedOut = true; ctrl.abort() }, timeoutMs) : null

    let res
    try {
      res = await fetch(`${BASE_URL}${path}`, {
        method: normalizedMethod,
        headers,
        signal: ctrl.signal,
        body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
      })
    } catch (err) {
      if (timer) clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', onParentAbort)
      if (!timedOut && err?.name === 'AbortError') throw err
      const apiErr = timedOut
        ? new ApiError(0, { message: 'Request timed out. Check your connection and try again.', code: 'timeout' })
        : new ApiError(0)
      if (attempt >= maxRetries) throw apiErr
      const waitMs = retryDelays[Math.min(attempt, retryDelays.length - 1)] ?? 500
      if (waitMs > maxRetryWaitMs) throw apiErr
      await abortableSleep(waitMs, signal)
      continue
    }
    if (timer) clearTimeout(timer)
    if (signal) signal.removeEventListener('abort', onParentAbort)

    const isJson = res.headers.get('content-type')?.includes('application/json')
    const data = res.status === 204 ? null : isJson ? await res.json().catch(() => null) : await res.text()
    if (res.ok) return data

    const retryAfterMs = parseRetryAfterMs(res.headers)
    const err = new ApiError(res.status, isJson ? data : null, { retryAfterMs })
    const canRetryStatus = RETRYABLE_READ_STATUSES.has(res.status)
    const waitMs = res.status === 429 && retryAfterMs !== null
      ? retryAfterMs
      : (retryDelays[Math.min(attempt, retryDelays.length - 1)] ?? 500)
    if (attempt >= maxRetries || !canRetryStatus || waitMs > maxRetryWaitMs) {
      throw err
    }
    await abortableSleep(waitMs, signal)
  }
}

// Downloads an authorised binary attachment with bearer token, returning { blob, fileName, contentType }.
export async function apiDownload(path, { getToken, signal, timeoutMs = 30_000 } = {}) {
  const headers = {}
  if (getToken) headers.Authorization = `Bearer ${await getToken()}`
  const ctrl = new AbortController()
  let timedOut = false
  const onParentAbort = () => ctrl.abort()
  if (signal) {
    if (signal.aborted) ctrl.abort()
    else signal.addEventListener('abort', onParentAbort, { once: true })
  }
  const timer = timeoutMs > 0 ? setTimeout(() => { timedOut = true; ctrl.abort() }, timeoutMs) : null
  let res
  try {
    res = await fetch(`${BASE_URL}${path}`, { method: 'GET', headers, signal: ctrl.signal })
  } catch (err) {
    if (timedOut) throw new ApiError(0, { message: 'Download timed out. Try again.', code: 'timeout' })
    if (err.name === 'AbortError') throw err
    throw new ApiError(0)
  } finally {
    if (timer) clearTimeout(timer)
    if (signal) signal.removeEventListener('abort', onParentAbort)
  }
  if (!res.ok) {
    const isJson = res.headers.get('content-type')?.includes('application/json')
    throw new ApiError(res.status, isJson ? await res.json().catch(() => null) : null)
  }
  const blob = await res.blob()
  const disposition = res.headers.get('content-disposition') || ''
  const match = disposition.match(/filename="([^"]+)"/i)
  return { blob, fileName: match?.[1] || 'attachment', contentType: res.headers.get('content-type') || blob.type }
}

// Like apiRequest, but for a plain-text answer streamed while it's written. Calls onText(textSoFar) as pieces
// arrive and resolves with the full text. Errors before streaming starts throw ApiError, as apiRequest does.
export async function apiStream(path, { body, getToken, signal, onText }) {
  const headers = { Accept: 'text/plain, application/json', 'Content-Type': 'application/json' }
  if (getToken) headers.Authorization = `Bearer ${await getToken()}`
  let res
  try {
    res = await fetch(`${BASE_URL}${path}`, { method: 'POST', headers, signal, body: JSON.stringify(body) })
  } catch (err) {
    if (err.name === 'AbortError') throw err
    throw new ApiError(0)
  }
  if (!res.ok) {
    const isJson = res.headers.get('content-type')?.includes('application/json')
    throw new ApiError(res.status, isJson ? await res.json().catch(() => null) : null)
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    text += decoder.decode(value, { stream: true })
    onText?.(text)
  }
  return text
}

const activeSseChannels = new Map()

// Closes all multiplexed SSE channels immediately (primarily for sign-out or test teardown).
export function resetSseStreams() {
  for (const channel of activeSseChannels.values()) {
    channel.ctrl.abort()
  }
  activeSseChannels.clear()
}

function createSharedSseChannel(channelKey, path, getToken) {
  const ctrl = new AbortController()
  const channel = {
    key: channelKey,
    ctrl,
    getToken,
    status: null,
    listeners: new Set(),
    started: false,
  }
  activeSseChannels.set(channelKey, channel)

  let delayMs = 2000
  const sleep = (ms) => new Promise((resolve) => {
    if (ctrl.signal.aborted) return resolve()
    const id = setTimeout(resolve, ms)
    ctrl.signal.addEventListener('abort', () => { clearTimeout(id); resolve() }, { once: true })
  })
  const emitStatus = (nextStatus) => {
    channel.status = nextStatus
    for (const sub of [...channel.listeners]) sub.onStatusChange?.(nextStatus)
  }
  const emitEvent = (parsed, eventName) => {
    for (const sub of [...channel.listeners]) sub.onEvent?.(parsed, eventName)
  }

  channel.start = () => {
    if (channel.started) return
    channel.started = true
    ;(async () => {
      while (!ctrl.signal.aborted && channel.listeners.size > 0) {
        let retryWaitMs = null
        try {
          const headers = { Accept: 'text/event-stream' }
          if (channel.getToken) headers.Authorization = `Bearer ${await channel.getToken()}`
          const res = await fetch(`${BASE_URL}${path}`, {
            method: 'GET',
            headers,
            signal: ctrl.signal,
            cache: 'no-store',
          })
          if ([401, 403, 404, 405].includes(res.status)) {
            emitStatus('stopped')
            break
          }
          if (res.status === 429 || res.status === 503) {
            retryWaitMs = parseRetryAfterMs(res.headers)
          }
          if (!res.ok || !res.body) {
            throw new Error(`SSE status ${res.status}`)
          }
          delayMs = 2000
          emitStatus('connected')

          const reader = res.body.getReader()
          const decoder = new TextDecoder()
          let buffer = ''
          for (;;) {
            const { done, value } = await reader.read()
            if (done || ctrl.signal.aborted || channel.listeners.size === 0) break
            buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')
            let idx
            while ((idx = buffer.indexOf('\n\n')) !== -1) {
              const rawBlock = buffer.slice(0, idx)
              buffer = buffer.slice(idx + 2)
              if (!rawBlock.trim()) continue
              let eventName = 'message'
              const dataLines = []
              for (const line of rawBlock.split('\n')) {
                if (line.startsWith(':')) continue
                if (line.startsWith('event:')) eventName = line.slice(6).trim()
                else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
              }
              if (!dataLines.length) continue
              const rawData = dataLines.join('\n')
              let parsed = rawData
              try { parsed = JSON.parse(rawData) } catch { /* leave raw */ }
              if (eventName === 'connected') {
                emitStatus('connected')
              } else {
                emitEvent(parsed, eventName)
              }
            }
          }
        } catch (err) {
          if (ctrl.signal.aborted || err?.name === 'AbortError') break
        }
        if (ctrl.signal.aborted || channel.listeners.size === 0) break
        emitStatus('reconnecting')
        const backoff = retryWaitMs != null ? Math.min(60_000, Math.max(delayMs, retryWaitMs)) : delayMs
        await sleep(backoff)
        delayMs = Math.min(20_000, delayMs * 2)
      }
      if (activeSseChannels.get(channelKey) === channel) {
        activeSseChannels.delete(channelKey)
      }
    })()
  }

  return channel
}

// Subscribes to an authenticated Server-Sent Events stream using fetch + Bearer token (never exposing tokens in URLs).
// Multiplexes active subscribers per stream path so portal/tab navigation never drops and reopens the upstream stream.
export function subscribeSseStream(path, { getToken, onEvent, onStatusChange, signal } = {}) {
  if (signal?.aborted) return () => {}
  const channelKey = `${BASE_URL}${path}`
  let channel = activeSseChannels.get(channelKey)
  if (!channel || channel.ctrl.signal.aborted) {
    channel = createSharedSseChannel(channelKey, path, getToken)
  } else if (getToken) {
    channel.getToken = getToken
  }

  const sub = { onEvent, onStatusChange }
  channel.listeners.add(sub)
  channel.start()
  if (channel.status) onStatusChange?.(channel.status)

  let closed = false
  const cleanup = () => {
    if (closed) return
    closed = true
    channel.listeners.delete(sub)
    if (channel.listeners.size === 0) {
      channel.ctrl.abort()
      if (activeSseChannels.get(channelKey) === channel) activeSseChannels.delete(channelKey)
    }
    if (signal) signal.removeEventListener('abort', cleanup)
  }
  if (signal) signal.addEventListener('abort', cleanup, { once: true })
  return cleanup
}
