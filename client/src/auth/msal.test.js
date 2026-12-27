// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'

const microsoft = vi.hoisted(() => ({
  account: { homeAccountId: 'account-1' },
  loginRedirect: vi.fn(),
  acquireTokenSilent: vi.fn(),
  acquireTokenRedirect: vi.fn(),
  handleRedirectPromise: vi.fn(),
}))

vi.mock('@azure/msal-browser', () => ({
  InteractionRequiredAuthError: class extends Error {},
  PublicClientApplication: class {
    initialize = async () => {}
    handleRedirectPromise = microsoft.handleRedirectPromise
    loginRedirect = microsoft.loginRedirect
    acquireTokenSilent = microsoft.acquireTokenSilent
    acquireTokenRedirect = microsoft.acquireTokenRedirect
    getAllAccounts = () => [microsoft.account]
    getActiveAccount = () => microsoft.account
    setActiveAccount = vi.fn()
  },
}))

afterEach(() => {
  sessionStorage.clear()
  vi.resetAllMocks()
  vi.resetModules()
  vi.unstubAllEnvs()
})

async function auth() {
  vi.stubEnv('VITE_ENTRA_CLIENT_ID', 'test-client')
  vi.stubEnv('VITE_ENTRA_TENANT_ID', 'test-tenant')
  return import('./msal.js')
}

it('binds an explicit completed sign-in to its state, keeps its ID for retries, and sees account switches', async () => {
  const before = await auth()
  microsoft.handleRedirectPromise.mockResolvedValueOnce(null)
  const instance = await before.createMsalInstance()
  await Promise.all([
    before.startSignIn(instance, 'previous-account'),
    before.startSignIn(instance, 'previous-account'),
  ])
  expect(microsoft.loginRedirect).toHaveBeenCalledOnce()
  const [{ state }] = microsoft.loginRedirect.mock.lastCall
  expect(state).toMatch(/^[0-9a-f-]{36}$/)
  microsoft.handleRedirectPromise.mockResolvedValue({ state, account: microsoft.account })

  vi.resetModules()
  const after = await auth()
  await after.createMsalInstance()
  const event = { accountId: microsoft.account.homeAccountId, eventId: state, switched: true }
  expect(after.pendingSignIn('previous-account')).toBeNull()
  expect(after.pendingSignIn(event.accountId)).toEqual(event)
  expect(after.pendingSignIn(event.accountId)).toEqual(event)
  after.acknowledgeSignIn(state)
  expect(after.pendingSignIn(event.accountId)).toBeNull()
})

it.each([true, false])('resumes the workspace after Graph consent (previously recorded: %s) without counting token renewal as sign-in', async (alreadyOpened) => {
  const before = await auth()
  microsoft.handleRedirectPromise.mockResolvedValueOnce(null)
  const instance = await before.createMsalInstance()
  const opening = before.pendingWorkspaceOpen()
  if (alreadyOpened) before.acknowledgeWorkspaceOpen(opening)
  microsoft.acquireTokenSilent.mockResolvedValueOnce({ accessToken: 'fake-api-token' })
  await before.getApiToken(instance, microsoft.account)
  expect(before.pendingSignIn(microsoft.account.homeAccountId)).toBeNull()
  microsoft.acquireTokenSilent.mockResolvedValueOnce({ scopes: [] })
  microsoft.acquireTokenRedirect.mockResolvedValueOnce(undefined)
  await expect(before.getGraphToken(instance, microsoft.account, ['Tasks.Read'], { interactive: true })).rejects.toBeInstanceOf(Error)
  expect(microsoft.acquireTokenRedirect).toHaveBeenCalledOnce()

  microsoft.handleRedirectPromise.mockResolvedValue({ account: microsoft.account, state: 'graph-consent-state' })
  vi.resetModules()
  const after = await auth()
  await after.createMsalInstance()
  expect(after.pendingSignIn(microsoft.account.homeAccountId)).toBeNull()
  expect(after.pendingWorkspaceOpen()).toBe(alreadyOpened ? null : opening)
})
