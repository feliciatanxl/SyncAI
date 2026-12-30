import { useCallback, useEffect, useRef, useState } from 'react'
import { useMsal } from '@azure/msal-react'
import { Button, MessageBar, MessageBarBody, MessageBarTitle, Spinner } from '@fluentui/react-components'
import { BrandLink } from '../components/Brand.jsx'
import { acknowledgeSignIn, acknowledgeWorkspaceOpen, getApiToken, pendingSignIn, pendingWorkspaceOpen, resetWorkspaceAudit, startSignIn } from '../auth/msal.js'
import { useProfilePhoto } from '../auth/useProfilePhoto.js'
import { apiRequest } from '../lib/api.js'
import { useT } from '../lib/i18n.js'
import AdminPortal from './AdminPortal.jsx'
import MemberPortal from './MemberPortal.jsx'

// Signed-in entry point: finds out who you are from the API, then opens the admin or member portal.
export default function Workspace() {
  const t = useT()
  const { instance } = useMsal()
  const account = instance.getActiveAccount() ?? instance.getAllAccounts()[0]
  const [me, setMe] = useState(null)
  const [error, setError] = useState(null)
  const [attempt, setAttempt] = useState(0)
  // MSAL returns a fresh account object on every render, so effects key on the stable ID instead.
  const accountId = account?.homeAccountId

  const getToken = useCallback(() => getApiToken(instance, instance.getAccount({ homeAccountId: accountId })), [instance, accountId])

  useEffect(() => {
    let live = true
    async function openWorkspace() {
      const signIn = pendingSignIn(accountId)
      const user = signIn
        ? await apiRequest('/signin', { method: 'POST', getToken, body: { eventId: signIn.eventId, switched: signIn.switched } })
        : await apiRequest('/me', { getToken })
      if (signIn) acknowledgeSignIn(signIn.eventId)
      if (!live) return
      const eventId = pendingWorkspaceOpen()
      if (eventId) {
        await apiRequest('/workspace-open', { method: 'POST', getToken, body: { eventId } })
        acknowledgeWorkspaceOpen(eventId)
      }
      if (live) setMe(user)
    }
    openWorkspace().catch((err) => { if (live) setError(err) })
    return () => { live = false }
  }, [getToken, accountId, attempt])

  const photo = useProfilePhoto(instance, accountId)

  // Give the audit request up to three seconds, including silent token acquisition.
  // Clear the local SyncAI session while keeping the browser signed in to Microsoft.
  const signingOut = useRef(false)
  const signOutId = useRef(null)
  async function signOut() {
    if (signingOut.current) return
    signingOut.current = true
    signOutId.current ??= crypto.randomUUID()
    const signal = AbortSignal.timeout(3000)
    const timedOut = new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))
    try {
      await Promise.race([timedOut, apiRequest('/signout', {
        method: 'POST',
        body: { eventId: signOutId.current },
        getToken: () => getApiToken(instance, account, { interactive: false }),
        signal,
      })])
    } catch {
      // Sign out anyway.
    }
    // clearCache removes SyncAI's cached accounts locally without starting an MSAL interaction. logoutRedirect with a
    // cancelled navigation left MSAL's "interaction in progress" flag set, so the next sign-in failed until a reload.
    try {
      await instance.clearCache()
      instance.setActiveAccount(null)
    } catch (err) {
      signingOut.current = false
      setError(err)
      return
    }
    resetWorkspaceAudit()
    window.location.replace('/')
  }

  const switchAccount = () => startSignIn(instance, accountId).catch(setError)
  // The Ask SyncAI conversation lives here so it survives switching tabs and is gone after signing out.
  const chat = useState([])
  const topBanner = error && (
    <MessageBar intent="error" className="portal-error">
      <MessageBarBody>{t('ws.error')}</MessageBarBody>
      <Button size="small" onClick={() => setError(null)}>{t('btn.dismiss')}</Button>
    </MessageBar>
  )
  const common = { me, photo, chat, tenantId: account?.tenantId, onSignOut: signOut, onSwitchAccount: switchAccount, topBanner }

  if (me) {
    return me.role === 'admin' && me.status === 'active'
      ? <AdminPortal {...common} getToken={getToken} />
      : <MemberPortal {...common} getToken={getToken} />
  }

  return (
    <div className="workspace">
      <header className="site-header">
        <div className="wrap header-inner">
          <BrandLink />
          <Button appearance="subtle" onClick={signOut}>{t('account.signOut')}</Button>
        </div>
      </header>
      <main id="main" className="wrap workspace-main">
        {error ? (
          <MessageBar intent="error" className="workspace-card">
            <MessageBarBody><MessageBarTitle>{t('ws.error')}</MessageBarTitle>{error.message}</MessageBarBody>
            <Button size="small" onClick={() => { setError(null); setAttempt((n) => n + 1) }}>{t('app.retry')}</Button>
          </MessageBar>
        ) : (
          <div className="center-page"><Spinner label={t('ws.checking')} /></div>
        )}
      </main>
    </div>
  )
}
