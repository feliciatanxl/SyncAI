// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FluentProvider, webLightTheme } from '@fluentui/react-components'
import { PreferencesContext } from '../lib/i18n.js'
import { STRINGS } from '../lib/strings.js'
import WhatsAppIntegrationCard from './WhatsAppIntegrationCard.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const en = STRINGS.en

let el
let root

async function renderCard(props) {
  if (root) {
    act(() => root.unmount())
    root = null
  }
  el?.remove()
  el = document.createElement('div')
  document.body.append(el)
  root = createRoot(el)
  await act(async () => {
    root.render(
      <PreferencesContext.Provider value={{ language: 'en' }}>
        <FluentProvider theme={webLightTheme}>
          <WhatsAppIntegrationCard {...props} />
        </FluentProvider>
      </PreferencesContext.Provider>,
    )
  })
}

afterEach(() => {
  if (root) {
    act(() => root.unmount())
    root = null
  }
  el?.remove()
  el = null
  vi.restoreAllMocks()
})

describe('WhatsAppIntegrationCard settings & role visibility', () => {
  it('shows read-only company WhatsApp status without edit/secret controls for team members & managers', async () => {
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({
      outboundConfigured: true,
      webhookConfigured: true,
      webhookReceiving: true,
      displayPhoneNumber: '+6565550199',
      businessDisplayName: 'Town Council Central Desk',
      realtimeSync: { listening: true, activeStreams: 2 },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }))

    await renderCard({ me: { id: 'u1', role: 'member', status: 'active' }, getToken: async () => 'tok' })
    expect(el.textContent).toContain('+6565550199')
    expect(el.textContent).toContain(en['waSettings.readOnly'])
    expect(el.querySelector('form')).toBeNull()
    expect(el.textContent).not.toContain(en['waSettings.verify'])
  })

  it('lets active admins update display settings and trigger connection verification cleanly', async () => {
    const fetchMock = vi.fn(async (url, init) => {
      if (String(url).includes('/api/admin/whatsapp/settings') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify({
          outboundConfigured: true,
          webhookConfigured: true,
          webhookReceiving: true,
          displayPhoneNumber: '+6565550199',
          businessDisplayName: 'Town Council Central Desk',
          aiDraftingEnabled: true,
          allowCustomerRepliesOnly: true,
          realtimeSync: { listening: true, activeStreams: 1 },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (String(url).includes('/api/admin/whatsapp/verify')) {
        return new Response(JSON.stringify({
          check: { ok: true, verifiedName: 'Town Council Central Desk', displayPhoneNumber: '+6565550199' },
          status: { outboundConfigured: true, webhookConfigured: true, webhookReceiving: true, displayPhoneNumber: '+6565550199', businessDisplayName: 'Town Council Central Desk', lastVerifyOk: true },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
    })
    globalThis.fetch = fetchMock

    await renderCard({ me: { id: 'a1', role: 'admin', status: 'active' }, getToken: async () => 'admin-tok' })
    expect(el.querySelector('form')).toBeTruthy()
    const verifyBtn = [...el.querySelectorAll('button')].find((b) => b.textContent.includes(en['waSettings.verify']))
    expect(verifyBtn).toBeTruthy()
    await act(async () => verifyBtn.click())
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/whatsapp/verify', expect.objectContaining({ method: 'POST' }))
    expect(el.textContent).toContain('Town Council Central Desk')
  })

  it('syncs the Meta-verified +65 display phone number into the edit form after Verify connection', async () => {
    const fetchMock = vi.fn(async (url, init) => {
      if (String(url).includes('/api/admin/whatsapp/settings') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify({
          outboundConfigured: true,
          webhookConfigured: true,
          webhookReceiving: true,
          displayPhoneNumber: null,
          businessDisplayName: 'SyncAI',
          aiDraftingEnabled: true,
          allowCustomerRepliesOnly: true,
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (String(url).includes('/api/admin/whatsapp/verify')) {
        return new Response(JSON.stringify({
          check: { ok: true, verifiedName: 'Leaf Plant', displayPhoneNumber: '+6580262125' },
          status: {
            outboundConfigured: true,
            webhookConfigured: true,
            webhookReceiving: true,
            displayPhoneNumber: '+6580262125',
            businessDisplayName: 'SyncAI',
            aiDraftingEnabled: true,
            allowCustomerRepliesOnly: true,
            lastVerifyOk: true,
          },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
    })
    globalThis.fetch = fetchMock

    await renderCard({ me: { id: 'a1', role: 'admin', status: 'active' }, getToken: async () => 'admin-tok' })
    const verifyBtn = [...el.querySelectorAll('button')].find((b) => b.textContent.includes(en['waSettings.verify']))
    await act(async () => verifyBtn.click())
    const inputs = [...el.querySelectorAll('input')]
    expect(inputs.some((i) => i.value === '+6580262125')).toBe(true)
    expect(el.textContent).toContain('+6580262125')
  })
})
