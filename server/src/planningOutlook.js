const GRAPH = 'https://graph.microsoft.com'
const PATH = '/v1.0/me/calendarView'
const TIME = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d+))?(Z|[+-]\d\d:\d\d)?$/

const AVAILABILITY_MESSAGES = {
  setup_required: 'Outlook scheduling is not configured on the SyncAI server. Ask an administrator to set the planning client secret and grant delegated Calendars.Read consent.',
  credential_rejected: 'Microsoft rejected the SyncAI server’s Outlook credential. Ask an administrator to check that the client secret value is current and belongs to the SyncAI API registration.',
  consent_required: 'Microsoft has not authorised SyncAI to check Outlook for scheduling. Ask your Microsoft 365 administrator to grant delegated Calendars.Read consent to the SyncAI API registration.',
  sign_in_required: 'Microsoft could not reuse your sign-in to verify Outlook. Sign out of SyncAI, then sign in with your Microsoft 365 work or school account and retry.',
  mailbox_unavailable: 'Microsoft could not open your Outlook calendar for scheduling. Check that your work or school account has an Exchange Online mailbox and ask your administrator to confirm calendar access.',
  calendar_access_denied: 'Microsoft denied access to your Outlook calendar for scheduling. Ask your Microsoft 365 administrator to check the mailbox, delegated Calendars.Read permission, and tenant access policies.',
  incomplete: 'Outlook did not return complete availability for this period. Retry, or choose a shorter planning period.',
  upstream_unavailable: 'SyncAI could not finish checking Outlook availability. Try again shortly. If it persists, ask an administrator to check the server’s Microsoft connection.',
}

export function outlookAvailabilityMessage(issue) {
  return AVAILABILITY_MESSAGES[issue] ?? 'Outlook availability could not be verified. Check your Microsoft 365 sign-in or ask an administrator to verify planning consent, then regenerate.'
}

function tokenIssue(status, code, error) {
  if ([7000215, 7000222, 7000218, 700016].includes(code) || error === 'invalid_client') return 'credential_rejected'
  if ([65001, 65004, 65005, 70011].includes(code) || error === 'consent_required' || error === 'invalid_scope') return 'consent_required'
  if (status === 429 || status >= 500) return 'upstream_unavailable'
  return 'sign_in_required'
}

function boundary(stamp, allDay) {
  const match = typeof stamp?.dateTime === 'string' && stamp.dateTime.match(TIME)
  if (!match) return NaN
  if (allDay) {
    if (match[1].slice(11) !== '00:00:00' || Number(match[2] || 0) !== 0) return NaN
    return Date.parse(match[1].slice(0, 10) + 'T00:00:00+08:00')
  }
  const offset = match[3] || (stamp.timeZone === 'Singapore Standard Time' || stamp.timeZone === 'Asia/Singapore' ? '+08:00'
    : stamp.timeZone === 'UTC' ? 'Z' : null)
  return offset ? Date.parse(match[1] + '.' + (match[2] ?? '').padEnd(3, '0').slice(0, 3) + offset) : NaN
}

export function createPlanningOutlook({
  clientId, clientSecret, fetchImpl = fetch, maxPages = 12,
  warn = (details) => console.warn('Planning Outlook check:', details),
} = {}) {
  return async function readOutlook(officerId, range, auth) {
    if (!auth?.assertion || auth.officerId !== officerId) return null
    const busy = []
    let complete = true
    let stage = 'token_exchange'
    function unavailable(issue, status, microsoftCode) {
      // Do not log tokens, identities, Graph event data, or upstream error text.
      warn({ stage, issue, ...(status && { status }), ...(microsoftCode && { microsoftCode }) })
      return { range, complete: false, busy, issue }
    }
    if (!clientId?.trim() || !clientSecret?.trim()) return unavailable('setup_required')
    if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(auth.tenantId)) return unavailable('sign_in_required')
    try {
      const signal = AbortSignal.timeout(12_000)
      const response = await fetchImpl('https://login.microsoftonline.com/' + auth.tenantId + '/oauth2/v2.0/token', {
        method: 'POST', signal, redirect: 'error',
        body: new URLSearchParams({
          client_id: clientId, client_secret: clientSecret, assertion: auth.assertion,
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', requested_token_use: 'on_behalf_of',
          scope: GRAPH + '/Calendars.Read',
        }),
      })
      if (!response.ok) {
        const failure = await response.json().catch(() => ({}))
        const code = Array.isArray(failure?.error_codes) ? failure.error_codes.find(Number.isInteger) : undefined
        return unavailable(tokenIssue(response.status, code, failure?.error), response.status, code)
      }
      const { access_token: token } = await response.json()
      if (typeof token !== 'string' || !token) return unavailable('upstream_unavailable')
      stage = 'calendar_view'
      const query = new URLSearchParams({
        startDateTime: range.start, endDateTime: range.end, $top: '100',
        $select: 'start,end,isAllDay,isCancelled,showAs',
      })
      let next = GRAPH + PATH + '?' + query
      for (let page = 0; next && page < maxPages; page++) {
        const url = new URL(next)
        if (url.origin !== GRAPH || url.pathname !== PATH || url.username || url.password) return unavailable('incomplete')
        const result = await fetchImpl(url, {
          signal, redirect: 'error',
          headers: { Authorization: 'Bearer ' + token, Prefer: 'outlook.timezone="Singapore Standard Time"' },
        })
        if (!result.ok) {
          const failure = await result.json().catch(() => ({}))
          const code = failure?.error?.code
          const mailbox = ['MailboxNotEnabledForRESTAPI', 'ErrorMailboxStoreUnavailable', 'MailboxNotSupportedForRESTAPI'].includes(code)
          const issue = result.status === 401 ? 'sign_in_required'
            : mailbox || result.status === 404 ? 'mailbox_unavailable'
              : result.status === 403 ? 'calendar_access_denied' : 'upstream_unavailable'
          return unavailable(issue, result.status, mailbox ? code : undefined)
        }
        const data = await result.json()
        if (!Array.isArray(data?.value)) return unavailable('incomplete')
        // Read exactly as the officer's browser reads the same calendar (graph.js, Phase 3D.2 Sub-batch 4E). Free and
        // cancelled events hold no time. Every other status, including a missing or unrecognised one, is busy: an
        // unrecognised status is Graph's `unknown` (F-53), never free. A timed event that starts and ends at the same
        // instant holds no time. Times that cannot be read, or that run backwards, make the read incomplete.
        for (const event of data.value) {
          if (event?.isCancelled === true || event?.showAs === 'free') continue
          const start = boundary(event?.start, event?.isAllDay)
          const end = boundary(event?.end, event?.isAllDay)
          if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || (start === end && event?.isAllDay)) {
            complete = false
            continue
          }
          if (start === end) continue
          busy.push({ start: new Date(start).toISOString(), end: new Date(end).toISOString() })
        }
        next = data['@odata.nextLink']
      }
      return complete && !next ? { range, busy, complete: true } : unavailable('incomplete')
    } catch {
      return unavailable('upstream_unavailable')
    }
  }
}
