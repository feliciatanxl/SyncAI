// Authenticated Server-Sent Events (SSE) broadcaster for WhatsApp case threads & unmatched queues.
// Combines PostgreSQL LISTEN/NOTIFY (catching writes from standalone webhookServer.js) with in-process emits
// and strictly filters every event by each subscriber's SQL case scope before streaming any byte.
import pg from 'pg'

export function createWhatsAppSyncBus({
  connectionString = '',
  clientFactory = null,
  cases = null,
  keepaliveMs = 25_000,
  coalesceMs = 60,
  maxPerUser = 6,
} = {}) {
  let nextSubId = 1
  const subscribers = new Map()
  let closed = false
  let pgClient = null
  let pgListening = false
  let hadListeningOnce = false
  let reconnectTimer = null
  let reconnectDelayMs = 2000
  let currentCases = cases

  const setCases = (store) => { currentCases = store }

  const evictOldestForUser = (userId) => {
    const mine = [...subscribers.values()].filter((s) => s.user?.id === userId)
    while (mine.length >= maxPerUser) {
      const oldest = mine.shift()
      if (!oldest) break
      oldest.cleanup()
    }
  }

  const sendSseFrame = (sub, eventName, data) => {
    if (!sub.alive || sub.res.writableEnded) return
    try {
      sub.res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`)
    } catch {
      sub.cleanup()
    }
  }

  const scheduleFlush = (sub, key, payload) => {
    if (!sub.alive || sub.res.writableEnded) return
    if (sub.pending.has(key)) return
    const timer = setTimeout(() => {
      sub.pending.delete(key)
      sendSseFrame(sub, 'wa_sync', payload)
    }, coalesceMs)
    timer.unref?.()
    sub.pending.set(key, timer)
  }

  const dispatch = async (event) => {
    if (closed || !event || subscribers.size === 0 || !currentCases?.filterScopedCaseIds) return
    const candidateIds = [
      ...(event.caseId ? [event.caseId] : []),
      ...(Array.isArray(event.candidateCaseIds) ? event.candidateCaseIds : []),
    ]
    const uniqueIds = [...new Set(candidateIds.filter(Boolean))]
    const isUnknownUnmatched = (event.type === 'unmatched' || event.matchStatus === 'unmatched') && uniqueIds.length === 0
    if (!uniqueIds.length && !isUnknownUnmatched) return

    const at = new Date().toISOString()
    await Promise.all([...subscribers.values()].map(async (sub) => {
      if (!sub.alive || sub.res.writableEnded) return
      try {
        if (isUnknownUnmatched) {
          if (['admin', 'manager'].includes(sub.user?.role)) {
            scheduleFlush(sub, 'unmatched', { type: 'unmatched', at })
          }
          return
        }
        const scoped = await currentCases.filterScopedCaseIds(sub.user, uniqueIds)
        if (!scoped.length || !sub.alive || sub.res.writableEnded) return
        const allowed = new Set(scoped)
        if (event.caseId && allowed.has(event.caseId)) {
          const payload = {
            type: event.type === 'case_reassigned' ? 'case_reassigned' : 'message',
            caseId: event.caseId,
            ...(event.contactId ? { contactId: event.contactId } : {}),
            ...(event.senderUserId ? { senderUserId: event.senderUserId } : {}),
            ...(event.direction ? { direction: event.direction } : {}),
            ...(event.status ? { status: event.status } : {}),
            at,
          }
          scheduleFlush(sub, `${payload.type}:${event.caseId}`, payload)
        }
        if (event.type === 'unmatched' || event.matchStatus === 'unmatched') {
          scheduleFlush(sub, 'unmatched', { type: 'unmatched', at })
        }
      } catch {
        // Never crash broadcaster or expose DB details on transient scope lookup error.
      }
    }))
  }

  const emitSync = (event) => {
    if (closed) return
    void dispatch(event)
  }

  const subscribe = (req, res) => {
    if (closed) return res.status(503).json({ message: 'Stream shutting down.' })
    evictOldestForUser(req.user.id)

    res.status(200)
    res.set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    res.flushHeaders?.()

    const id = nextSubId++
    const sub = {
      id,
      user: req.user,
      res,
      alive: true,
      pending: new Map(),
      keepalive: null,
      cleanup: () => {
        if (!sub.alive) return
        sub.alive = false
        clearInterval(sub.keepalive)
        for (const t of sub.pending.values()) clearTimeout(t)
        sub.pending.clear()
        subscribers.delete(id)
        if (!res.writableEnded) {
          try { res.end() } catch { /* ignore */ }
        }
      },
    }

    subscribers.set(id, sub)
    sendSseFrame(sub, 'connected', { ok: true, at: new Date().toISOString() })

    sub.keepalive = setInterval(() => {
      if (!sub.alive || res.writableEnded) return sub.cleanup()
      try {
        res.write(': keepalive\n\n')
      } catch {
        sub.cleanup()
      }
    }, keepaliveMs)
    sub.keepalive.unref?.()

    req.on('close', sub.cleanup)
    res.on('close', sub.cleanup)
  }

  const scheduleReconnect = () => {
    if (closed || reconnectTimer || (!connectionString && !clientFactory)) return
    const wait = reconnectDelayMs
    reconnectDelayMs = Math.min(30_000, reconnectDelayMs * 2)
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      void startListening()
    }, wait)
    reconnectTimer.unref?.()
  }

  const broadcastResync = () => {
    if (closed || subscribers.size === 0) return
    const at = new Date().toISOString()
    for (const sub of [...subscribers.values()]) {
      scheduleFlush(sub, 'resync', { type: 'resync', at })
    }
  }

  const startListening = async () => {
    if (closed || (!connectionString && !clientFactory)) return false
    try {
      const client = clientFactory
        ? clientFactory()
        : new pg.Client({
          connectionString,
          keepAlive: true,
          keepAliveInitialDelayMillis: 10_000,
          connectionTimeoutMillis: 10_000,
        })
      pgClient = client
      client.on('error', (err) => {
        pgListening = false
        console.warn('WhatsApp LISTEN client error:', err?.code || err?.message || 'error')
        try { client.end().catch(() => {}) } catch { /* ignore */ }
        if (pgClient === client) pgClient = null
        scheduleReconnect()
      })
      client.on('end', () => {
        pgListening = false
        if (pgClient === client) pgClient = null
        scheduleReconnect()
      })
      client.on('notification', (msg) => {
        if (msg?.channel !== 'syncai_wa_sync' || !msg.payload) return
        try {
          const parsed = JSON.parse(msg.payload)
          void dispatch(parsed)
        } catch { /* ignore malformed notify */ }
      })
      await client.connect()
      await client.query('LISTEN syncai_wa_sync')
      pgListening = true
      reconnectDelayMs = 2000
      if (hadListeningOnce) {
        broadcastResync()
      }
      hadListeningOnce = true
      return true
    } catch (err) {
      pgListening = false
      console.warn('WhatsApp LISTEN connect deferred:', err?.code || err?.message || 'error')
      scheduleReconnect()
      return false
    }
  }

  const close = async () => {
    closed = true
    pgListening = false
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
    for (const sub of [...subscribers.values()]) sub.cleanup()
    if (pgClient) {
      const c = pgClient
      pgClient = null
      await c.end().catch(() => {})
    }
  }

  return {
    setCases,
    subscribe,
    emitSync,
    startListening,
    close,
    get stats() {
      return { subscribers: subscribers.size, pgListening }
    },
  }
}
