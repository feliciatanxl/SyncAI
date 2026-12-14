import { InteractionRequiredAuthError, PublicClientApplication } from '@azure/msal-browser'
import { errorKind } from '../lib/graph.js'

const env = import.meta.env
const clientId = env.VITE_ENTRA_CLIENT_ID
const tenantId = env.VITE_ENTRA_TENANT_ID

// Without an app registration the site still runs; the sign-in button explains what is missing.
export const authConfigured = Boolean(clientId && tenantId)

// The scope exposed under "Expose an API" in the app registration. Tokens for it are what the Express API accepts.
const apiScope = env.VITE_API_SCOPE || `api://${clientId}/access_as_user`

// Scopes for the sign-in itself. Consent to the API scope is asked for up front, so later token requests stay silent.
export const loginRequest = {
  scopes: ['openid', 'profile', 'User.Read'],
  extraScopesToConsent: [apiScope],
  prompt: 'select_account',
}

// Silent attempts that fail this way need the user at Microsoft. Personal accounts' sign-in page refuses to load
// in MSAL's hidden iframe, which surfaces as a timeout rather than an interaction-required error.
const NEEDS_REDIRECT = new Set(['timed_out', 'monitor_window_timeout'])

// Returns an access token for the SyncAI API, sending the user to Microsoft only if consent or sign-in is needed.
export async function getApiToken(instance, account, { interactive = true } = {}) {
  const request = { scopes: [apiScope], account }
  try {
    return (await instance.acquireTokenSilent(request)).accessToken
  } catch (err) {
    if (interactive && (err instanceof InteractionRequiredAuthError || NEEDS_REDIRECT.has(err?.errorCode))) {
      await tokenRedirect(instance, request)
    }
    throw err
  }
}

// Microsoft Graph scopes, asked for one feature at a time (incremental consent) and never at sign-in beyond
// User.Read. Read-only by design: nothing here may end in .ReadWrite, .Send or .default.
export const GRAPH_SCOPES = {
  profile: ['User.Read'],
  // Calendars.ReadBasic was refused (403 ErrorAccessDenied) for personal Outlook accounts, so plain read it is.
  calendar: ['Calendars.Read'],
  tasks: ['Tasks.Read'],
}

// Returns an access token for Microsoft Graph. This is NOT a SyncAI API token: use getApiToken for Express.
// Silent by default; pass { interactive: true } only from a click handler, which sends the user to Microsoft
// to consent to exactly `scopes`. A silent failure that needs the user is thrown for the caller to explain.
export async function getGraphToken(instance, account, scopes, { interactive = false } = {}) {
  if (!account) throw Object.assign(new Error('No signed-in Microsoft account.'), { errorCode: 'no_account_error' })
  // loginHint keeps the consent screen on the signed-in account rather than offering another one.
  const request = { scopes, account, loginHint: account.username }
  let missing = false
  try {
    const result = await instance.acquireTokenSilent(request)
    // Microsoft can answer silently with a token for what was consented earlier, leaving the new scope out.
    // Graph would refuse that token with a 403, so it counts as "consent still needed" instead.
    missing = !hasScopes(result.scopes, scopes)
    if (missing) throw new InteractionRequiredAuthError('consent_required', 'Microsoft did not grant the requested permission.')
    return result.accessToken
  } catch (err) {
    const needsUser = err instanceof InteractionRequiredAuthError || NEEDS_REDIRECT.has(err?.errorCode)
    // prompt=consent only when Microsoft skipped the scope silently: a plain redirect would skip it again.
    if (needsUser && interactive) await tokenRedirect(instance, missing ? { ...request, prompt: 'consent' } : request)
    throw err
  }
}

// Whether every wanted scope is in the list Microsoft says it granted (short or full-URL form, any case).
// A response without a scope list is taken at its word.
export function hasScopes(granted, wanted) {
  if (!Array.isArray(granted)) return true
  const have = granted.map((s) => s.toLowerCase())
  return wanted.every((w) => have.some((s) => s === w.toLowerCase() || s.endsWith(`/${w.toLowerCase()}`)))
}

// The signed-in person's Microsoft profile photo as an object URL, or null when they have none or Microsoft
// won't share it. Uses the User.Read consent from sign-in and never redirects: initials are a fine fallback.
export async function getProfilePhoto(instance, account) {
  try {
    const { accessToken } = await instance.acquireTokenSilent({ scopes: ['User.Read'], account })
    const res = await fetch('https://graph.microsoft.com/v1.0/me/photo/$value', { headers: { Authorization: `Bearer ${accessToken}` } })
    return res.ok ? URL.createObjectURL(await res.blob()) : null
  } catch {
    return null
  }
}

export async function createMsalInstance() {
  if (!authConfigured) return null
  const instance = new PublicClientApplication({
    auth: {
      clientId,
      authority: `https://login.microsoftonline.com/${tenantId}`,
      redirectUri: env.VITE_ENTRA_REDIRECT_URI || `${window.location.origin}/login`,
      postLogoutRedirectUri: `${window.location.origin}/`,
    },
    cache: { cacheLocation: 'sessionStorage' },
  })
  await instance.initialize()
  // A failed return from Microsoft still lands signed in; a refused Graph consent is kept for the panel that asked.
  const redirectResponse = await instance.handleRedirectPromise().catch((err) => {
    if (returnSection(null)) noteGraphError(errorKind(err))
    return null
  })
  const attempt = readAuditState(LOGIN_ATTEMPT)
  if (redirectResponse?.account) {
    const account = redirectResponse.account
    instance.setActiveAccount(account)
    const event = completedLogin(attempt, redirectResponse)
    if (event) writeAuditState(COMPLETED_LOGIN, event)
  }
  // A token/consent round trip resumes the workspace that initiated it.
  const resume = readAuditState(TOKEN_REDIRECT)
  if (resume) {
    openingId = resume.openingId
    opened = resume.opened
  }
  writeAuditState(TOKEN_REDIRECT, null)
  writeAuditState(LOGIN_ATTEMPT, null)
  const [first] = instance.getAllAccounts()
  if (first && !instance.getActiveAccount()) instance.setActiveAccount(first)
  return instance
}

const LOGIN_ATTEMPT = 'syncai.loginAttempt'
const COMPLETED_LOGIN = 'syncai.completedLogin'
const TOKEN_REDIRECT = 'syncai.tokenRedirect'
// One workspace opening per browser document. SPA remounts and retries reuse this ID.
let openingId = crypto.randomUUID()
let opened = false
let loginRedirectInFlight = false

function readAuditState(key) {
  try { return JSON.parse(sessionStorage.getItem(key)) } catch { return null }
}

function writeAuditState(key, value) {
  try {
    if (value === null) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, JSON.stringify(value))
  } catch { /* MSAL also requires browser storage for redirect login. */ }
}

function completedLogin(attempt, response) {
  if (!attempt || attempt.eventId !== response?.state || !response.account?.homeAccountId) return null
  const accountId = response.account.homeAccountId
  return { accountId, eventId: attempt.eventId, switched: Boolean(attempt.previousId && attempt.previousId !== accountId) }
}

export async function startSignIn(instance, previousId) {
  if (loginRedirectInFlight) return
  loginRedirectInFlight = true
  const eventId = crypto.randomUUID()
  writeAuditState(LOGIN_ATTEMPT, { eventId, previousId })
  try {
    await instance.loginRedirect({ ...loginRequest, state: eventId })
  } catch (err) {
    loginRedirectInFlight = false
    writeAuditState(LOGIN_ATTEMPT, null)
    throw err
  }
}

async function tokenRedirect(instance, request) {
  // A second interaction can fail while the first still owns the redirect.
  const ownsMarker = !readAuditState(TOKEN_REDIRECT)
  if (ownsMarker) writeAuditState(TOKEN_REDIRECT, { openingId, opened })
  try {
    await instance.acquireTokenRedirect(request)
  } catch (err) {
    if (ownsMarker) writeAuditState(TOKEN_REDIRECT, null)
    throw err
  }
}

export function pendingSignIn(accountId) {
  const event = readAuditState(COMPLETED_LOGIN)
  return event?.accountId === accountId ? event : null
}

export function acknowledgeSignIn(eventId) {
  if (readAuditState(COMPLETED_LOGIN)?.eventId === eventId) writeAuditState(COMPLETED_LOGIN, null)
}

export function pendingWorkspaceOpen() {
  return opened ? null : openingId
}

export function acknowledgeWorkspaceOpen(eventId) {
  if (eventId === openingId) opened = true
}

export function resetWorkspaceAudit() {
  writeAuditState(LOGIN_ATTEMPT, null)
  writeAuditState(COMPLETED_LOGIN, null)
  writeAuditState(TOKEN_REDIRECT, null)
  openingId = crypto.randomUUID()
  opened = false
}

// Consent sends the browser to Microsoft and back, which resets the portal to Overview. The section that asked
// is remembered for that one round trip so the person lands where they clicked Connect.
const RETURN_SECTION = 'syncai.returnSection'
export function markReturnSection(section) {
  try { sessionStorage.setItem(RETURN_SECTION, section) } catch { /* storage blocked: they land on Overview */ }
}
export function returnSection(fallback) {
  try { return sessionStorage.getItem(RETURN_SECTION) || fallback } catch { return fallback }
}
export function clearReturnSection() {
  try { sessionStorage.removeItem(RETURN_SECTION) } catch {}
}

// Why the last Graph consent round trip failed (a kind from errorKind, never a token), shown once on return.
const GRAPH_ERROR = 'syncai.graphError'
function noteGraphError(kind) {
  try { sessionStorage.setItem(GRAPH_ERROR, kind) } catch {}
}
export function graphReturnError() {
  try { return sessionStorage.getItem(GRAPH_ERROR) } catch { return null }
}
export function clearGraphReturnError() {
  try { sessionStorage.removeItem(GRAPH_ERROR) } catch {}
}
