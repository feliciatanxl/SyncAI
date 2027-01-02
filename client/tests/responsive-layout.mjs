// Real-browser responsive CSS, focus management, and cross-category navigation checks (Playwright + Vite).
// Run manually from repo root or client/: `node client/tests/responsive-layout.mjs`
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'vite'

const __dirname = dirname(fileURLToPath(import.meta.url))
const clientDir = resolve(__dirname, '..')
const require = createRequire(import.meta.url)

async function loadPlaywright() {
  try {
    return await import('playwright')
  } catch {
    if (process.env.PLAYWRIGHT_MODULE_PATH && existsSync(process.env.PLAYWRIGHT_MODULE_PATH)) {
      return await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href)
    }
    const localNpx = join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx')
    if (localNpx && existsSync(localNpx)) {
      for (const dir of readdirSync(localNpx)) {
        const candidate = join(localNpx, dir, 'node_modules', 'playwright', 'index.mjs')
        if (existsSync(candidate)) return await import(pathToFileURL(candidate).href)
      }
    }
    try {
      return require('playwright')
    } catch {
      throw new Error('Playwright is not installed. Set PLAYWRIGHT_MODULE_PATH or install playwright to run browser layout tests.')
    }
  }
}

function findChromiumExecutable() {
  if (process.env.CHROMIUM_EXECUTABLE_PATH && existsSync(process.env.CHROMIUM_EXECUTABLE_PATH)) {
    return process.env.CHROMIUM_EXECUTABLE_PATH
  }
  const cacheDir = join(process.env.LOCALAPPDATA || '', 'ms-playwright')
  if (cacheDir && existsSync(cacheDir)) {
    for (const entry of readdirSync(cacheDir).sort().reverse()) {
      if (!entry.startsWith('chromium-')) continue
      const exe = join(cacheDir, entry, 'chrome-win64', 'chrome.exe')
      if (existsSync(exe)) return exe
      const linuxBin = join(cacheDir, entry, 'chrome-linux64', 'chrome')
      if (existsSync(linuxBin)) return linuxBin
    }
  }
  return undefined
}

const HARNESS_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>SyncAI Browser Layout Verification</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/__pw_entry__.js"></script>
  </body>
</html>`

const HARNESS_ENTRY = `import '/src/styles/tokens.css'
import '/src/styles/site.css'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { PublicClientApplication } from '@azure/msal-browser'
import { MsalProvider } from '@azure/msal-react'
import { FluentProvider, webLightTheme } from '@fluentui/react-components'
import { MemoryRouter } from 'react-router-dom'
import { PreferencesProvider } from '/src/lib/preferences.jsx'
import { useT } from '/src/lib/i18n.js'
import MemberPortal from '/src/pages/MemberPortal.jsx'

const account = {
  homeAccountId: 'pw-home-1',
  localAccountId: 'pw-local-1',
  environment: 'login.microsoftonline.com',
  tenantId: 'tenant-1',
  username: 'manager@example.test',
  name: 'Alex Tan',
}
const mockMsal = new PublicClientApplication({
  auth: {
    clientId: '00000000-0000-4000-8000-000000000001',
    authority: 'https://login.microsoftonline.com/common',
  },
})
mockMsal.getAllAccounts = () => [account]
mockMsal.getActiveAccount = () => account
mockMsal.getAccount = () => account
mockMsal.acquireTokenSilent = async () => ({ accessToken: 'mock-graph-token', account })
const me = {
  id: 'u-mgr-1',
  role: 'manager',
  status: 'active',
  displayName: 'Alex Tan',
  email: 'manager@example.test',
  teams: [{ id: 'tm-1', name: 'Zone A Team', kind: 'manager' }],
}

function Harness() {
  const t = useT()
  return React.createElement(MemberPortal, {
    me,
    photo: null,
    chat: React.createElement('div', null, 'Chat placeholder'),
    tenantId: 'tenant-1',
    getToken: async () => 'mock-api-token',
    onSignOut: () => {},
    onSwitchAccount: () => {},
    topBanner: React.createElement('span', { className: 'small muted' }, t('nav.cases')),
  })
}

window.localStorage.setItem('syncai.section', 'cases')
window.localStorage.setItem('syncai.sidebar.collapsed', 'false')

createRoot(document.getElementById('root')).render(
  React.createElement(
    MsalProvider,
    { instance: mockMsal },
    React.createElement(
      PreferencesProvider,
      null,
      React.createElement(
        FluentProvider,
        { theme: webLightTheme },
        React.createElement(MemoryRouter, null, React.createElement(Harness)),
      ),
    ),
  ),
)
`

function buildMockFixtures() {
  const now = Date.now()
  const iso = (offsetHours) => new Date(now + offsetHours * 3_600_000).toISOString()
  const contacts = [
    {
      id: 'ct-1',
      caseId: 'c-101',
      name: 'Mrs Tan',
      contactType: 'resident',
      hasPhone: true,
      maskedPhone: '+65 •••• 1234',
      active: true,
      whatsappEligible: true,
      consentStatus: 'granted',
      windowOpen: true,
      windowOpenUntil: iso(12),
      unreadCount: 1,
      failedCount: 0,
      historicalFailedCount: 0,
      unackedCount: 0,
      repliedStatus: 'awaiting_reply',
      lastMessagePreview: 'Checking lift lobby lights',
      lastMessageAt: iso(-1),
      conversationStatus: 'needs_reply',
    },
  ]
  const cases = [
    {
      id: 'c-101',
      number: 'CAS-2026-101',
      title: 'Corridor lighting fault & water seepage inspection',
      category: 'Maintenance',
      stage: 'in_progress',
      teamId: 'tm-1',
      ownerId: 'u-off-1',
      estate: 'Zone A',
      block: 'Blk 211',
      unit: '#05-12',
      urgency: 'high',
      description: 'Resident reported ceiling seepage near lift lobby.',
      deadline: iso(16),
      followUpDue: iso(24),
      version: 1,
      archivedAt: null,
      cancelledAt: null,
      blockers: [],
      checkpoints: [{ id: 'cp-1', kind: 'inspection', title: 'Inspect ceiling moisture', completed: true, requiredForClosure: true }],
      evidence: [{ id: 'ev-1', title: 'Lobby photo', type: 'Photo', status: 'verified', requiredForClosure: true, hasFile: true, fileName: 'lobby.jpg' }],
      timeline: [{ id: 'tl-1', at: iso(-10), type: 'update', title: 'Case opened', summary: 'Logged at operations desk', source: 'SyncAI', actor: 'Alex Tan' }],
      history: [],
      communications: [],
      linkedDuties: [
        {
          assignmentId: 'asg-101',
          dutyId: 'duty-101',
          title: 'Site electrical inspection Blk 211',
          category: 'Inspection',
          type: 'fixed',
          status: 'scheduled',
          officerId: 'u-off-1',
          officerName: 'Officer One',
          startAt: iso(20),
          endAt: iso(21),
          deadline: iso(30),
          durationMinutes: 60,
          location: 'Blk 211',
          progress: { completedMinutes: 0, remainingMinutes: 60 },
        },
      ],
      taskRefs: [],
      pendingRequest: null,
      contactCount: 1,
      whatsappUnreadCount: 1,
      whatsappAlertCount: 1,
      whatsappUnackedCount: 0,
      whatsappAwaitingReplyCount: 1,
      whatsappTotalCount: 1,
      detailHydrated: true,
    },
    {
      id: 'c-102',
      number: 'CAS-2026-102',
      title: 'Lift handrail audit completed',
      category: 'Inspection',
      stage: 'closed',
      teamId: 'tm-1',
      ownerId: 'u-mgr-1',
      estate: 'Zone B',
      block: 'Blk 305',
      unit: 'Lift A',
      urgency: 'low',
      description: 'Audit complete.',
      deadline: iso(48),
      followUpDue: null,
      version: 2,
      archivedAt: null,
      cancelledAt: null,
      blockers: [],
      checkpoints: [{ id: 'cp-2', kind: 'inspection', title: 'Signed off', completed: true, requiredForClosure: true }],
      evidence: [{ id: 'ev-2', title: 'Audit report', type: 'Report', status: 'verified', requiredForClosure: true, hasFile: true }],
      timeline: [],
      history: [],
      communications: [],
      linkedDuties: [],
      taskRefs: [],
      pendingRequest: null,
    },
  ]
  const officers = [
    { id: 'u-mgr-1', name: 'Alex Tan' },
    { id: 'u-off-1', name: 'Officer One' },
  ]
  const teams = [{ id: 'tm-1', name: 'Zone A Team', officers }]
  const whatsappStatus = {
    enabled: true,
    outboundConfigured: true,
    webhookConfigured: true,
    webhookReceiving: true,
    aiDraftingEnabled: true,
    displayPhoneNumber: '+6565550199',
    businessDisplayName: 'EM Services Desk',
  }
  const messages = [
    {
      id: 'wa-1',
      caseId: 'c-101',
      contactId: 'ct-1',
      direction: 'inbound',
      messageMode: 'inbound',
      body: 'Hello, when can the inspector visit Blk 211?',
      status: 'received',
      matchStatus: 'matched',
      createdAt: iso(-1),
    },
  ]
  return { cases, contacts, officers, teams, whatsappStatus, messages }
}

async function run() {
  const { chromium } = await loadPlaywright()
  const outDir = mkdtempSync(join(tmpdir(), 'syncai-pw-'))
  const virtualHtmlPath = join(clientDir, '__pw__.html').replace(/\\/g, '/')
  const virtualEntryPath = join(clientDir, 'src', '__pw_entry__.js').replace(/\\/g, '/')

  const vitePlugin = {
    name: 'pw-harness-build',
    resolveId(id) {
      if (id === '/__pw__.html' || id === virtualHtmlPath) return virtualHtmlPath
      if (id === '/__pw_entry__.js' || id === virtualEntryPath) return virtualEntryPath
      if (id.startsWith('/src/')) return join(clientDir, id.slice(1)).replace(/\\/g, '/')
      return null
    },
    load(id) {
      if (id === virtualHtmlPath) return HARNESS_HTML
      if (id === virtualEntryPath) return HARNESS_ENTRY
      return null
    },
  }

  await build({
    root: clientDir,
    logLevel: 'silent',
    plugins: [vitePlugin],
    build: {
      outDir,
      emptyOutDir: true,
      rollupOptions: { input: virtualHtmlPath },
    },
  })

  const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' }
  const httpServer = createHttpServer((req, res) => {
    const cleanUrl = (req.url || '/').split('?')[0]
    const rel = cleanUrl === '/' ? '__pw__.html' : cleanUrl.replace(/^\/+/, '')
    const target = resolve(outDir, rel)
    if (!target.startsWith(resolve(outDir)) || !existsSync(target)) {
      res.writeHead(404)
      res.end('Not found')
      return
    }
    res.writeHead(200, { 'Content-Type': mime[extname(target)] || 'application/octet-stream' })
    res.end(readFileSync(target))
  })
  await new Promise((ok) => httpServer.listen(0, '127.0.0.1', ok))
  const address = httpServer.address()
  const baseUrl = `http://127.0.0.1:${address.port}/__pw__.html`

  const browser = await chromium.launch({
    headless: true,
    executablePath: findChromiumExecutable(),
    args: ['--no-proxy-server'],
  })

  const fixtures = buildMockFixtures()
  const longUrl = 'https://towncouncil.example.test/inspection/portal/cases/CAS-2026-101/appointments/very-long-unbroken-segment-to-verify-css-wrapping-1234567890'
  const longSuggestion = `Dear [Recipient], regarding [Case Number], please review our schedule link at ${longUrl} and confirm availability at [Time]. Regards, [Your Name].`

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    page.on('pageerror', (err) => console.error('[browser pageerror]', err))
    page.on('console', (msg) => {
      if (msg.type() === 'error') console.error('[browser console.error]', msg.text())
    })
    page.on('response', (res) => {
      if (res.status() >= 400) console.error('[browser http error]', res.status(), res.url())
    })

    page.on('requestfailed', (req) => {
      if (!req.url().includes('/api/whatsapp/stream')) {
        console.error('[browser requestfailed]', req.url(), req.failure()?.errorText)
      }
    })
    await page.route('https://**/*', (route) => {
      let hostname = ''
      try {
        hostname = new URL(route.request().url()).hostname
      } catch {
        hostname = ''
      }
      if (hostname === 'graph.microsoft.com') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ value: [] }) })
      }
      return route.abort()
    })
    await page.route('**/api/**', async (route) => {
      const req = route.request()
      const url = new URL(req.url())
      const p = url.pathname
      const json = (data, status = 200) => route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(data),
      })

      if (p === '/api/whatsapp/stream') {
        return route.fulfill({
          status: 200,
          headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' },
          body: 'event: connected\ndata: {}\n\n',
        })
      }
      if (p === '/api/cases') {
        return json({
          cases: fixtures.cases,
          archivedCount: 0,
          cancelledCount: 0,
          officers: fixtures.officers,
          managedOfficerIds: fixtures.officers.map((o) => o.id),
          teams: fixtures.teams,
          categories: ['Maintenance', 'Inspection'],
          workloadByOfficer: [],
          unmatchedWhatsappCount: 0,
          unmatchedConversationCount: 0,
          whatsappStatus: fixtures.whatsappStatus,
          integrations: { tasksApi: true, approvalsApi: false, rippleApi: false },
        })
      }
      if (p === '/api/cases/c-101' || p === '/api/cases/c-102') {
        const id = p.split('/').pop()
        return json(fixtures.cases.find((c) => c.id === id))
      }
      if (p === '/api/notifications') return json({ items: [], unreadCount: 0 })
      if (p === '/api/cases/c-101/contacts') return json({ contacts: fixtures.contacts, whatsappStatus: fixtures.whatsappStatus })
      if (p === '/api/cases/c-101/whatsapp/messages') return json({ messages: fixtures.messages, hasMore: false, contacts: fixtures.contacts, whatsappStatus: fixtures.whatsappStatus })
      if (p === '/api/cases/c-101/whatsapp/drafts') return json({ drafts: [] })
      if (p.endsWith('/whatsapp/draft')) return json({ draft: longSuggestion, aiSource: 'groq', cautions: [] })
      if (p.endsWith('/communications/analyze')) return json({ actions: [] })
      if (p === '/api/planning/calendar') {
        return json({
          officers: fixtures.officers,
          assignments: [],
          fixedHistory: [],
          conflicts: [],
          accepted: [],
          recordedTravel: [],
          bookingTravel: [],
          exceptions: [],
          categories: ['Inspection', 'Maintenance'],
          priorityFactors: [],
        })
      }
      if (p === '/api/planning/preferences') return json({ workStart: '08:30', workEnd: '18:00', days: [1, 2, 3, 4, 5], maxMinutes: 480, lunchByDay: {} })
      if (p === '/api/planning/exceptions') return json({ exceptions: [] })
      if (p === '/api/my-teams') {
        return json([{ id: 'tm-1', name: 'Zone A Team', members: [{ id: 'u-off-1', displayName: 'Officer One', email: 'off1@example.test', role: 'member' }], managers: [] }])
      }
      return json({})
    })

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(1000)
    const initialBody = await page.evaluate(() => document.getElementById('root')?.innerHTML?.slice(0, 300) || '(empty)')
    if (!initialBody || initialBody === '(empty)') {
      console.error('[browser debug] #root was empty after goto! console/errors above.')
    }
    await page.waitForSelector('h1, .portal-nav', { timeout: 15000 })
    const hasCasesBtn = await page.locator('.portal-nav button:has-text("Case Action Centre")').count()
    if (hasCasesBtn && !(await page.locator('.case-create-btn').count())) {
      await page.locator('.portal-nav button:has-text("Case Action Centre")').first().click()
    }
    await page.waitForSelector('.case-create-btn')

    // 1. Check QA-06 toolbar & Create case button + Phase 4 table/tabs across Desktop (1440), Tablet w/ sidebar (880), Mobile (390)
    for (const [w, h, label] of [[1440, 900, 'desktop'], [880, 900, 'tablet-sidebar'], [390, 844, 'mobile']]) {
      await page.setViewportSize({ width: w, height: h })
      await page.waitForTimeout(120)
      const listMetrics = await page.evaluate(() => {
        const vw = window.innerWidth
        const docOverflow = document.documentElement.scrollWidth > vw + 1
        const btn = document.querySelector('.case-create-btn')
        const panel = document.querySelector('.case-list-panel')
        const btnRect = btn?.getBoundingClientRect()
        const panelRect = panel?.getBoundingClientRect()
        const row = document.querySelector('.case-table tbody tr')
        const rowRect = row?.getBoundingClientRect()
        return {
          vw,
          docOverflow,
          hasBtn: Boolean(btnRect),
          btnWidth: btnRect?.width || 0,
          btnHeight: btnRect?.height || 0,
          btnRight: btnRect?.right || 0,
          panelRight: panelRect?.right || vw,
          rowRight: rowRect?.right || 0,
        }
      })
      assert.equal(listMetrics.hasBtn, true, `${label}: Create case button missing`)
      assert.ok(listMetrics.btnWidth > 50 && listMetrics.btnHeight >= 24, `${label}: Create case collapsed`)
      assert.ok(listMetrics.btnRight <= listMetrics.vw + 1, `${label}: Create case overflows right of viewport (${listMetrics.btnRight} > ${listMetrics.vw})`)
      assert.ok(listMetrics.btnRight <= listMetrics.panelRight + 2, `${label}: Create case clipped past panel (${listMetrics.btnRight} > ${listMetrics.panelRight})`)
      assert.ok(listMetrics.rowRight <= listMetrics.vw + 2, `${label}: Case table overflows viewport (${listMetrics.rowRight} > ${listMetrics.vw})`)
    }

    // 2. Dialog focus restoration (Create Case -> Cancel -> Create button regains focus)
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.click('.case-create-btn')
    await page.waitForSelector('[role="dialog"]')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(150)
    const createFocusRestored = await page.evaluate(() => document.activeElement?.classList?.contains('case-create-btn'))
    assert.equal(createFocusRestored, true, 'Closing Create Case dialog must restore focus to Create button')

    // 3. Open CaseDetails & verify section tab labels aren't clipped at tablet/mobile widths
    await page.click('.case-table tbody tr')
    await page.waitForSelector('.case-details-workspace')
    for (const [w, h, label] of [[880, 900, 'tablet'], [390, 844, 'mobile']]) {
      await page.setViewportSize({ width: w, height: h })
      await page.waitForTimeout(120)
      const tabReport = await page.evaluate(() => {
        const navCol = document.querySelector('.case-ws-nav-col')
        const navList = document.querySelector('.case-ws-nav')
        const navRect = navCol?.getBoundingClientRect()
        const isRowStrip = navList ? getComputedStyle(navList).flexDirection === 'row' : false
        const labels = [...document.querySelectorAll('.case-ws-tab-label')]
        return {
          isRowStrip,
          items: labels.map((el) => {
            const r = el.getBoundingClientRect()
            return {
              text: el.textContent?.trim(),
              clippedX: !isRowStrip && navRect ? r.right > navRect.right + 3 : false,
              scrollW: el.scrollWidth,
              clientW: el.clientWidth,
            }
          }),
        }
      })
      assert.ok(tabReport.items.length >= 6, `${label}: expected section tabs`)
      for (const item of tabReport.items) {
        assert.equal(item.clippedX, false, `${label}: tab "${item.text}" clipped past nav column`)
        assert.ok(item.scrollW <= item.clientW + 3, `${label}: tab "${item.text}" horizontal overflow (${item.scrollW} > ${item.clientW})`)
      }
    }

    // 4. QA-04: Verify Timeline & Notes shows linked duty & navigates cleanly to My Plan
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.click('[role="tab"]:has-text("Timeline & Notes")')
    await page.locator('.case-tab-panel', { hasText: 'Site electrical inspection Blk 211' }).waitFor({ state: 'visible' })
    const hasRawPath = await page.evaluate(() => /\/api\/(?:tasks|ripple|approvals)/.test(document.body.textContent || ''))
    assert.equal(hasRawPath, false, 'UI must never expose raw /api/ paths')
    await page.click('button:has-text("View in My Plan")')
    await page.waitForSelector('h1:has-text("My Plan")')

    // Return to Cases -> CAS-2026-101 -> Communications
    await page.click('button:has-text("Case Action Centre")')
    await page.waitForSelector('.case-table tbody tr')
    await page.click('.case-table tbody tr')
    await page.waitForSelector('.case-details-workspace')
    await page.click('[role="tab"]:has-text("Communications")')
    await page.waitForSelector('.comm-composer textarea')

    // 5. QA-03: Long AI suggestion wraps cleanly across Desktop (1440), Tablet (880), Mobile (390) & all buttons remain accessible
    await page.fill('.comm-composer textarea', 'Draft kept before AI suggest')
    await page.click('.comm-ai-bar button:has-text("Suggest reply")')
    await page.waitForSelector('.comm-suggestion-preview-text')

    for (const [w, h, label] of [[1440, 900, 'desktop'], [880, 900, 'tablet'], [390, 844, 'mobile']]) {
      await page.setViewportSize({ width: w, height: h })
      await page.waitForTimeout(120)
      if (w <= 760) {
        const threadVisible = await page.evaluate(() => Boolean(document.querySelector('.comm-suggestion-preview-text')?.offsetParent))
        if (!threadVisible) {
          const item = page.locator('.comm-conv-item').first()
          if (await item.count()) await item.click()
        }
      }
      const suggMetrics = await page.evaluate(() => {
        const vw = window.innerWidth
        const p = document.querySelector('.comm-suggestion-preview-text')
        const card = document.querySelector('.comm-suggestion-preview')
        const pRect = p?.getBoundingClientRect()
        const cRect = card?.getBoundingClientRect()
        const actionTexts = ['Replace draft', 'Insert suggestion', 'Keep current draft', 'Review & Send']
        const buttons = actionTexts.map((txt) => {
          const btn = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(txt))
          const r = btn?.getBoundingClientRect()
          return { txt, found: Boolean(r), w: r?.width || 0, h: r?.height || 0, right: r?.right || 0 }
        })
        return {
          vw,
          textHeight: pRect?.height || 0,
          pScrollW: p?.scrollWidth || 0,
          pClientW: p?.clientWidth || 0,
          cardRight: cRect?.right || 0,
          buttons,
        }
      })
      assert.ok(suggMetrics.textHeight > 36, `${label}: long AI suggestion must wrap across lines (height=${suggMetrics.textHeight})`)
      assert.ok(suggMetrics.pScrollW <= suggMetrics.pClientW + 3, `${label}: long AI suggestion overflowed (${suggMetrics.pScrollW} > ${suggMetrics.pClientW})`)
      assert.ok(suggMetrics.cardRight <= suggMetrics.vw + 2, `${label}: suggestion card overflowed viewport`)
      for (const b of suggMetrics.buttons) {
        assert.equal(b.found, true, `${label}: missing action button ${b.txt}`)
        assert.ok(b.w > 20 && b.h > 20, `${label}: collapsed button ${b.txt}`)
        assert.ok(b.right <= suggMetrics.vw + 2, `${label}: button ${b.txt} clipped past viewport (${b.right} > ${suggMetrics.vw})`)
      }
    }

    // 6. QA-22: Insights drawer focus moves inside drawer and restores to Insights button on Escape & Close
    await page.setViewportSize({ width: 1440, height: 900 })
    const insightsBtn = page.locator('.comm-top-actions button:has-text("Insights")')
    await insightsBtn.click()
    await page.waitForSelector('.comm-insights')
    await page.waitForTimeout(80)
    const focusedInsideInsights = await page.evaluate(() => Boolean(document.querySelector('.comm-insights')?.contains(document.activeElement)))
    assert.equal(focusedInsideInsights, true, 'Opening Insights must move focus into the drawer')

    await page.keyboard.press('Escape')
    await page.waitForTimeout(80)
    const insightsGoneAndRestored = await page.evaluate(() => (
      !document.querySelector('.comm-insights') && Boolean(document.activeElement?.textContent?.includes('Insights'))
    ))
    assert.equal(insightsGoneAndRestored, true, 'Pressing Escape must close Insights and restore focus to Insights button')

    await insightsBtn.click()
    await page.waitForSelector('.comm-insights')
    await page.waitForTimeout(80)
    await page.click('.comm-insights .comm-insights-head button')
    await page.waitForTimeout(80)
    const restoredOnCloseClick = await page.evaluate(() => (
      !document.querySelector('.comm-insights') && Boolean(document.activeElement?.textContent?.includes('Insights'))
    ))
    assert.equal(restoredOnCloseClick, true, 'Clicking Close on Insights must restore focus to Insights button')

    console.log('ALL PLAYWRIGHT RESPONSIVE, FOCUS & CROSS-CATEGORY CHECKS PASSED')
  } finally {
    await browser.close()
    await new Promise((ok) => httpServer.close(ok))
    rmSync(outDir, { recursive: true, force: true })
  }
}

run().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
