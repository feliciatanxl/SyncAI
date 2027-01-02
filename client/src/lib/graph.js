import { parseEmailTask } from './taskEmail.js'

// Small read-only Microsoft Graph client. Every call is a GET with a delegated token the caller supplies
// (see getGraphToken in auth/msal.js); tokens are never stored, logged or sent anywhere but Graph.
const GRAPH_BASE = 'https://graph.microsoft.com/v1.0'

// Everything that can go wrong, reduced to a `kind` the UI has a message for (strings: graph.err.<kind>).
export class GraphError extends Error {
  constructor(kind, status = 0, code = null, { detail = null, requestId = null } = {}) {
    super(`Microsoft Graph request failed (${kind})`)
    this.name = 'GraphError'
    this.kind = kind
    this.status = status
    this.code = code
    this.detail = detail
    this.requestId = requestId
  }
}

// Microsoft's own error text, cut short and with anything shaped like a token or key removed.
export function sanitise(message) {
  if (typeof message !== 'string' || !message.trim()) return null
  return message.replace(/[\w+/=.-]{40,}/g, '[removed]').replace(/\s+/g, ' ').trim().slice(0, 240)
}

// What the UI shows for a failure: the kind, plus Microsoft's status, code, message and request ID when known.
export function errorInfo(err) {
  const kind = errorKind(err)
  if (err instanceof GraphError) return { kind, status: err.status, code: err.code, detail: err.detail, requestId: err.requestId }
  return { kind, status: null, code: err?.errorCode ?? null, detail: null, requestId: null }
}

const MSAL_KINDS = {
  user_cancelled: 'cancelled',
  access_denied: 'cancelled',
  interaction_in_progress: 'busy',
  no_account_error: 'account',
  no_account_found: 'account',
  login_required: 'account',
  account_mismatch: 'account',
  no_network_connectivity: 'network',
  post_request_failed: 'network',
  get_request_failed: 'network',
  timed_out: 'consent',
  monitor_window_timeout: 'consent',
}

// Maps a GraphError or an MSAL error to one of: consent, cancelled, admin, busy, account, token, audience,
// permission, denied, unsupported, network, unavailable.
export function errorKind(err) {
  if (err instanceof GraphError) return err.kind
  // AADSTS90094 / 900941: the tenant only lets an administrator consent to this permission.
  if (/AADSTS90094|admin(istrator)? (consent|approval)/i.test(`${err?.errorMessage ?? ''} ${err?.message ?? ''}`)) return 'admin'
  if (MSAL_KINDS[err?.errorCode]) return MSAL_KINDS[err.errorCode]
  if (err?.name === 'InteractionRequiredAuthError') return 'consent'
  return 'token'
}

const MISSING_PERMISSION = /Authorization_RequestDenied|InsufficientPrivileges|insufficient privileges|missing (scope|permission)|required scopes/i

function httpKind(status, code, message) {
  if (status === 401) return /audience/i.test(message ?? '') ? 'audience' : 'token'
  if (status === 403) {
    if (/Mailbox|NotSupported/i.test(code ?? '')) return 'unsupported'
    // A 403 is not always a consent problem: only call it "permission" when Microsoft says a scope is missing.
    // ErrorAccessDenied with the scope already in the token is Microsoft refusing this mailbox or account.
    return MISSING_PERMISSION.test(`${code} ${message}`) ? 'permission' : 'denied'
  }
  // Guests and personal accounts have no Exchange Online mailbox in the tenant they signed in to.
  if (status === 404 || /Mailbox|NotSupported/i.test(code ?? '')) return 'unsupported'
  return 'unavailable'
}

// GET a Graph path (or a full @odata.nextLink) and return the parsed body, or throw GraphError.
export async function graphRequest(pathOrUrl, { getToken, signal, headers } = {}) {
  const url = pathOrUrl.startsWith('/') ? `${GRAPH_BASE}${pathOrUrl}` : pathOrUrl
  // A nextLink comes from a response body: the token must never follow it off Graph.
  if (!url.startsWith(`${GRAPH_BASE}/`)) throw new GraphError('unavailable')
  const token = await getToken()
  let res
  try {
    res = await fetch(url, { signal, headers: { Accept: 'application/json', ...headers, Authorization: `Bearer ${token}` } })
  } catch (err) {
    if (err.name === 'AbortError') throw err
    throw new GraphError('network')
  }
  const body = await res.json().catch(() => null)
  if (!res.ok) {
    const error = body?.error ?? {}
    const inner = error.innerError ?? error.innererror ?? {}
    throw new GraphError(httpKind(res.status, error.code, error.message), res.status, error.code ?? null, {
      detail: sanitise(error.message),
      requestId: inner['request-id'] ?? res.headers.get('request-id') ?? null,
    })
  }
  recordGraphConnectionFromUrl(url)
  return body
}

const connectedFeatures = new Set()
const connectionListeners = new Set()
const FEATURE_SCOPE = { tasks: 'tasks.read', calendar: 'calendars.read' }

function recordGraphConnectionFromUrl(url) {
  let changed = false
  if (/\/me\/todo\//i.test(url) && !connectedFeatures.has('tasks')) {
    connectedFeatures.add('tasks')
    changed = true
  }
  if (/\/me\/(?:calendar|events)/i.test(url) && !connectedFeatures.has('calendar')) {
    connectedFeatures.add('calendar')
    changed = true
  }
  if (changed) {
    for (const listener of [...connectionListeners]) listener()
  }
}

function hasCachedGraphToken(account, feature) {
  const wantedScope = FEATURE_SCOPE[feature]
  if (!wantedScope || !account?.homeAccountId || typeof sessionStorage === 'undefined') return false
  try {
    const nowSec = Math.floor(Date.now() / 1000)
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i)
      if (!key) continue
      const raw = sessionStorage.getItem(key)
      if (!raw || !raw.includes('"AccessToken"')) continue
      const entry = JSON.parse(raw)
      if (entry?.credentialType !== 'AccessToken') continue
      if (entry.homeAccountId !== account.homeAccountId) continue
      if (entry.expiresOn && Number(entry.expiresOn) <= nowSec) continue
      const scopes = String(entry.target || '').toLowerCase().split(/\s+/)
      if (scopes.some((s) => s === wantedScope || s.endsWith(`/${wantedScope}`))) return true
    }
  } catch {
    return false
  }
  return false
}

// Non-intrusive check (in-memory Graph session + MSAL sessionStorage token cache) with zero hidden iframes.
export function isGraphFeatureConnected(feature, account = null) {
  return connectedFeatures.has(feature) || hasCachedGraphToken(account, feature)
}

export function subscribeGraphConnection(listener) {
  connectionListeners.add(listener)
  return () => { connectionListeners.delete(listener) }
}

export function resetGraphConnectionState() {
  connectedFeatures.clear()
}

// One automatic attempt per key for each page load: remounts (React StrictMode, leaving and reopening a
// section) reuse the first result instead of asking Microsoft again, so a refused request is sent once.
// `fresh` is for a person's own click on Connect or Refresh.
const attempts = new Map()
export function remembered(key, run, fresh = false) {
  if (fresh || !attempts.has(key)) attempts.set(key, run())
  return attempts.get(key)
}

// Every item of a paged Graph collection, following @odata.nextLink for at most maxPages requests.
async function graphPages(url, options, maxPages) {
  const items = []
  for (let page = 0; url && page < maxPages; page++) {
    const data = await graphRequest(url, options)
    if (options.requireCollection && !Array.isArray(data?.value)) throw new GraphError('unavailable')
    items.push(...(data?.value ?? []))
    url = data?.['@odata.nextLink']
  }
  return { items, truncated: Boolean(url) }
}

export const getProfile = (getToken, signal) =>
  graphRequest('/me?$select=displayName,mail,userPrincipalName,jobTitle', { getToken, signal })

// Only what the list shows. Calendars.Read would also allow body, attendees and attachments, but SyncAI
// has no use for them, so they are never requested.
const EVENT_FIELDS = 'id,subject,start,end,isAllDay,showAs,isCancelled,location,sensitivity'
// Graph's own availability values. Anything else, or none, is 'unknown' and treated as busy (Phase 3D.2 Sub-batch 4B, F-53).
const SHOW_AS = new Set(['free', 'tentative', 'busy', 'oof', 'workingElsewhere', 'unknown'])
const SINGAPORE_OUTLOOK_ZONE = 'Singapore Standard Time'
const EXPLICIT_OFFSET = /(Z|[+-]\d\d:\d\d)$/
const ALL_DAY_BOUNDARY = /^\d{4}-\d\d-\d\dT00:00:00(?:\.0+)?(?:Z|[+-]\d\d:\d\d)?$/

function parseDateTime(dateTime, defaultOffset = 'Z') {
  if (typeof dateTime !== 'string') return null
  const date = new Date(EXPLICIT_OFFSET.test(dateTime) ? dateTime : `${dateTime.slice(0, 23)}${defaultOffset}`)
  return Number.isNaN(date.getTime()) ? null : date
}

function eventDate(stamp, allDay) {
  if (typeof stamp?.dateTime !== 'string') return null
  const { dateTime, timeZone } = stamp
  // All-day boundaries are dates, with an exclusive end. Keep the date returned by Outlook. Like the server's planning
  // read (planningOutlook.js), an all-day boundary that is not midnight cannot be read.
  const isSingapore = timeZone === SINGAPORE_OUTLOOK_ZONE || timeZone === 'Asia/Singapore'
  if (allDay) return ALL_DAY_BOUNDARY.test(dateTime) ? parseDateTime(`${dateTime.slice(0, 10)}T00:00:00Z`) : null
  if (!EXPLICIT_OFFSET.test(dateTime) && timeZone && timeZone !== 'UTC' && !isSingapore) return null
  return parseDateTime(dateTime, isSingapore ? '+08:00' : 'Z')
}

// One Graph event as the UI needs it, or null if it is cancelled or has no usable times. A private event's subject and
// location are hidden, but its availability is the officer's own and is kept, so the calendar and the planner, which
// reads the same calendar on the server, agree on what is busy (Phase 3D.2 Sub-batch 4E).
export function toEvent(raw) {
  if (!raw?.id || raw.isCancelled) return null
  const allDay = Boolean(raw.isAllDay)
  const start = eventDate(raw.start, allDay)
  const end = eventDate(raw.end, allDay)
  if (!start || !end || end < start || (allDay && +end === +start)) return null
  const restricted = raw.sensitivity !== 'normal'
  return {
    id: raw.id,
    subject: restricted ? null : raw.subject?.trim() || null,
    start,
    end,
    allDay,
    restricted,
    minutes: Math.max(0, Math.round((end - start) / 60_000)),
    showAs: SHOW_AS.has(raw.showAs) ? raw.showAs : 'unknown',
    location: restricted ? null : raw.location?.displayName?.trim() || null,
  }
}

// The signed-in person's own events between two instants, soonest first, following Graph's paging.
// Reports a partial range if pagination reaches its limit or an event cannot be read.
export async function listEvents({ getToken, start, end, signal, maxPages = 12 }) {
  const query = new URLSearchParams({
    startDateTime: start.toISOString(),
    endDateTime: end.toISOString(),
    $select: EVENT_FIELDS,
    $orderby: 'start/dateTime',
    $top: '50',
  })
  const { items, truncated } = await graphPages(`/me/calendarView?${query}`, {
    getToken, signal, headers: { Prefer: `outlook.timezone="${SINGAPORE_OUTLOOK_ZONE}"` }, requireCollection: true,
  }, maxPages)
  const active = items.filter((item) => !item?.isCancelled)
  const events = active.map(toEvent).filter(Boolean)
  return { events, truncated: truncated || events.length !== active.length }
}

export function formatDuration(minutes, locale) {
  const part = (n, unit) => new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short' }).format(n)
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return [hours > 0 && part(hours, 'hour'), (rest > 0 || hours === 0) && part(rest, 'minute')].filter(Boolean).join(' ')
}

// ---- Microsoft To Do (read-only, Tasks.Read) ----

const TASK_STATUS = new Set(['notStarted', 'inProgress', 'completed', 'waitingOnOthers', 'deferred'])
const IMPORTANCE = new Set(['low', 'normal', 'high'])

// The signed-in person's own To Do lists, their default list first.
export async function listTaskLists({ getToken, signal, maxPages = 4 }) {
  const { items } = await graphPages('/me/todo/lists', { getToken, signal }, maxPages)
  return items
    .map((raw) => ({ id: raw.id, name: raw.displayName?.trim() || null, isDefault: raw.wellknownListName === 'defaultList' }))
    .sort((a, b) => b.isDefault - a.isDefault)
}

// One Graph todoTask as the UI needs it. Most tasks have no due date, so `due` is often null.
// shortcut: due times are read as UTC, which is what To Do sends; honour dueDateTime.timeZone if that changes.
export function toTask(raw) {
  const status = TASK_STATUS.has(raw.status) ? raw.status : 'notStarted'
  return {
    id: raw.id,
    title: raw.title?.trim() || null,
    status,
    done: status === 'completed',
    importance: IMPORTANCE.has(raw.importance) ? raw.importance : 'normal',
    due: parseDateTime(raw.dueDateTime?.dateTime),
  }
}

// Open tasks before completed ones; within each, soonest due first and tasks without a due date last.
function byOpenThenDue(a, b) {
  return a.done - b.done || (a.due ?? Infinity) - (b.due ?? Infinity)
}

// The tasks of one of the person's own lists, following Graph's paging.
// shortcut: stops after maxPages x 100 tasks and reports `truncated`, raise maxPages for longer lists.
export async function listTasks({ getToken, listId, signal, maxPages = 5 }) {
  const { items, truncated } = await graphPages(`/me/todo/lists/${encodeURIComponent(listId)}/tasks?$top=100`, { getToken, signal }, maxPages)
  return { tasks: items.map((raw) => {
    const task = toTask(raw)
    const type = String(raw.body?.contentType ?? '').toLowerCase()
    if (typeof raw.body?.content === 'string' && (type !== 'html' || typeof document !== 'undefined') &&
      parseEmailTask({ content: raw.body.content, contentType: type })) task.emailGenerated = true
    return task
  }).sort(byOpenThenDue), truncated }
}

// Load the selected task only. The list ID is part of the Graph address, not a task property.
export async function getTaskDetails({ getToken, listId, taskId, signal }) {
  const raw = await graphRequest(`/me/todo/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(taskId)}`, { getToken, signal })
  if (!raw || raw.id !== taskId) throw new GraphError('unavailable')
  return {
    ...toTask(raw), listId,
    body: {
      content: typeof raw.body?.content === 'string' ? raw.body.content : '',
      contentType: String(raw.body?.contentType ?? '').toLowerCase() === 'html' ? 'html' : 'text',
    },
    createdAt: parseDateTime(raw.createdDateTime),
    modifiedAt: parseDateTime(raw.lastModifiedDateTime),
  }
}

// A due date in the viewer's own timezone (or `timeZone`, for tests): To Do stores "due on the 12th" as
// midnight where the person set it, so the local date is the one they meant.
export function formatDue(task, locale, timeZone) {
  return task.due ? task.due.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone }) : null
}
