import { getStatus, NETWORK_ERROR } from './httpStatus.js'

const BASE_URL = (import.meta.env?.VITE_API_BASE_URL || '/api').replace(/\/$/, '')

export class ApiError extends Error {
  constructor(status, body) {
    const info = status === 0 ? NETWORK_ERROR : getStatus(status) ?? { ...NETWORK_ERROR, code: status }
    super(body?.message || info.message)
    this.name = 'ApiError'
    this.status = status
    this.info = info
    this.body = body
  }
}

// Calls the SyncAI API. Resolves with the parsed body (null for 204), or throws ApiError.
// `getToken` is an async function returning an Entra access token, passed in by the caller.
export async function apiRequest(path, { method = 'GET', body, getToken, signal, timeoutMs = 25_000 } = {}) {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData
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
      method,
      headers,
      signal: ctrl.signal,
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    })
  } catch (err) {
    if (timedOut) throw new ApiError(0, { message: 'Request timed out. Check your connection and try again.', code: 'timeout' })
    if (err.name === 'AbortError') throw err
    throw new ApiError(0)
  } finally {
    if (timer) clearTimeout(timer)
    if (signal) signal.removeEventListener('abort', onParentAbort)
  }

  const isJson = res.headers.get('content-type')?.includes('application/json')
  const data = res.status === 204 ? null : isJson ? await res.json().catch(() => null) : await res.text()
  if (!res.ok) throw new ApiError(res.status, isJson ? data : null)
  return data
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

// Subscribes to an authenticated Server-Sent Events stream using fetch + Bearer token (never exposing tokens in URLs).
export function subscribeSseStream(path, { getToken, onEvent, onStatusChange, signal } = {}) {
  const ctrl = new AbortController()
  const onParentAbort = () => ctrl.abort()
  if (signal) {
    if (signal.aborted) {
      ctrl.abort()
      return () => {}
    }
    signal.addEventListener('abort', onParentAbort, { once: true })
  }

  let delayMs = 2000
  const sleep = (ms) => new Promise((resolve) => {
    if (ctrl.signal.aborted) return resolve()
    const id = setTimeout(resolve, ms)
    ctrl.signal.addEventListener('abort', () => { clearTimeout(id); resolve() }, { once: true })
  })

  ;(async () => {
    while (!ctrl.signal.aborted) {
      try {
        const headers = { Accept: 'text/event-stream' }
        if (getToken) headers.Authorization = `Bearer ${await getToken()}`
        const res = await fetch(`${BASE_URL}${path}`, {
          method: 'GET',
          headers,
          signal: ctrl.signal,
          cache: 'no-store',
        })
        if ([401, 403, 404, 405].includes(res.status)) {
          onStatusChange?.('stopped')
          break
        }
        if (!res.ok || !res.body) {
          throw new Error(`SSE status ${res.status}`)
        }
        delayMs = 2000
        onStatusChange?.('connected')

        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        for (;;) {
          const { done, value } = await reader.read()
          if (done || ctrl.signal.aborted) break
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
              onStatusChange?.('connected')
            } else {
              onEvent?.(parsed, eventName)
            }
          }
        }
      } catch (err) {
        if (ctrl.signal.aborted || err?.name === 'AbortError') break
      }
      if (ctrl.signal.aborted) break
      onStatusChange?.('reconnecting')
      await sleep(delayMs)
      delayMs = Math.min(20_000, delayMs * 2)
    }
  })()

  return () => {
    ctrl.abort()
    if (signal) signal.removeEventListener('abort', onParentAbort)
  }
}
