import { afterEach, describe, expect, it, vi } from 'vitest'
import { caseDataMode, createApiCaseService, createDemoCaseService } from './caseService.js'

const member = { id: 'u1', status: 'active', role: 'member', displayName: 'Officer One' }
const manager = { id: 'm1', status: 'active', role: 'manager', displayName: 'Manager' }

describe('caseDataMode', () => {
  it('uses the API unless demo data is explicitly configured, in development too', () => {
    expect(caseDataMode({ DEV: false })).toBe('api')
    expect(caseDataMode({ DEV: true })).toBe('api')
    expect(caseDataMode({ DEV: true, VITE_CASE_DATA: 'api' })).toBe('api')
    expect(caseDataMode({ DEV: false, VITE_CASE_DATA: 'demo' })).toBe('demo')
    expect(caseDataMode({ DEV: true, VITE_CASE_DATA: 'nonsense' })).toBe('api')
  })
})

describe('API adapter', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('reports a missing endpoint as an error instead of falling back to demo cases', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ message: 'Not found' }), { status: 404, headers: { 'content-type': 'application/json' } })))
    const service = createApiCaseService(async () => 'token')
    expect(service.mode).toBe('api')
    await expect(service.list()).rejects.toMatchObject({ status: 404 })
    expect(fetch).toHaveBeenCalledWith('/api/cases', expect.objectContaining({ method: 'GET' }))
  })

  it('sends PATCH/POST/multipart CRUD, download, brief and notification calls to the real API endpoints', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (String(url).endsWith('/file')) {
        return new Response('hello bytes', {
          status: 200,
          headers: { 'content-type': 'text/plain', 'content-disposition': 'attachment; filename="note.txt"' },
        })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } })
    })
    vi.stubGlobal('fetch', fetchMock)
    const service = createApiCaseService(async () => 'tok')

    await service.list({ archived: 'archived', block: 'Blk 12' })
    expect(fetchMock).toHaveBeenLastCalledWith('/api/cases?archived=archived&block=Blk+12', expect.objectContaining({ method: 'GET' }))

    await service.update('c1', { title: 'Updated', expectedVersion: 2 })
    expect(fetchMock).toHaveBeenLastCalledWith('/api/cases/c1', expect.objectContaining({ method: 'PATCH' }))

    await service.archive('c1', 'Quarter archive', 2)
    expect(fetchMock).toHaveBeenLastCalledWith('/api/cases/c1/archive', expect.objectContaining({ method: 'POST' }))

    await service.addBlocker('c1', { title: 'Lift part' })
    expect(fetchMock).toHaveBeenLastCalledWith('/api/cases/c1/blockers', expect.objectContaining({ method: 'POST' }))

    await service.completeCheckpoint('c1', 'cp1', { completed: true, notes: 'Done' })
    expect(fetchMock).toHaveBeenLastCalledWith('/api/cases/c1/checkpoints/cp1/complete', expect.objectContaining({ method: 'POST' }))

    const fd = new FormData()
    fd.append('title', 'Inspection photo')
    await service.addEvidence('c1', fd)
    const [, evInit] = fetchMock.mock.calls.at(-1)
    expect(evInit.method).toBe('POST')
    expect(evInit.body).toBe(fd)
    expect(new Headers(evInit.headers).get('Content-Type')).toBeNull()

    const dl = await service.downloadEvidenceFile('c1', 'ev1')
    expect(dl.fileName).toBe('note.txt')
    expect(await dl.blob.text()).toBe('hello bytes')

    await service.verifyEvidence('c1', 'ev1', 'verify', '')
    expect(fetchMock).toHaveBeenLastCalledWith('/api/cases/c1/evidence/ev1/verify', expect.objectContaining({ method: 'POST' }))

    await service.generateBrief('c1', 'en')
    expect(fetchMock).toHaveBeenLastCalledWith('/api/cases/c1/brief', expect.objectContaining({ method: 'POST' }))

    await service.listNotifications()
    expect(fetchMock).toHaveBeenLastCalledWith('/api/notifications', expect.objectContaining({ method: 'GET' }))

    await service.markNotificationsRead(['overdue:c1:1'])
    expect(fetchMock).toHaveBeenLastCalledWith('/api/notifications/read', expect.objectContaining({ method: 'POST' }))

    await service.summarizeConversation('c1', { contactId: 'ct-1', language: 'en' })
    expect(fetchMock).toHaveBeenLastCalledWith('/api/cases/c1/whatsapp/summarize', expect.objectContaining({ method: 'POST' }))

    await service.translateMessage('c1', { messageId: 'wa-1', contactId: 'ct-1', language: 'zh' })
    expect(fetchMock).toHaveBeenLastCalledWith('/api/cases/c1/whatsapp/translate', expect.objectContaining({ method: 'POST' }))
  })
})

describe('demo adapter', () => {
  it('keeps each instance isolated and starts fresh', async () => {
    const a = createDemoCaseService(member)
    const b = createDemoCaseService(member)
    await a.addNote('demo-case-001', 'Called resident')
    const aCase = (await a.list()).cases.find((c) => c.id === 'demo-case-001')
    const bCase = (await b.list()).cases.find((c) => c.id === 'demo-case-001')
    expect(aCase.timeline.length).toBe(bCase.timeline.length + 1)
  })

  it('returns copies, so callers cannot change the store', async () => {
    const s = createDemoCaseService(member)
    const first = await s.list()
    first.cases[0].title = 'changed'
    expect((await s.list()).cases[0].title).not.toBe('changed')
  })

  it('refuses changes outside the member’s scope and empty input', async () => {
    const s = createDemoCaseService(member)
    await expect(s.addNote('demo-case-002', 'x')).rejects.toThrow(/cannot change/)
    await expect(s.addNote('demo-case-001', '  ')).rejects.toThrow(/required/)
  })

  it('turns a member’s closure into a request a manager decides', async () => {
    const s = createDemoCaseService(member)
    const requested = await s.moveStage('demo-case-004', 'closed', 'All done')
    expect(requested.stage).toBe('ready_for_closure')
    expect(requested.pendingRequest).toMatchObject({ type: 'closure' })
    await expect(s.decideRequest('demo-case-004', true)).rejects.toThrow(/manager/)
  })

  it('lets a manager close a ready case and records the change', async () => {
    const s = createDemoCaseService(manager)
    const before = (await s.list()).cases.find((c) => c.id === 'demo-case-004')
    const closed = await s.moveStage('demo-case-004', 'closed')
    expect(closed.stage).toBe('closed')
    expect(closed.history.length).toBe(before.history.length + 1)
    // CAS-2026-001 has an active blocker, so it can't skip to Closure Ready.
    await expect(s.moveStage('demo-case-001', 'ready_for_closure')).rejects.toThrow(/blocker/)
  })

  it('records logged communications with honest channel label', async () => {
    const s = createDemoCaseService(member)
    const c = await s.logCommunication('demo-case-001', { channel: 'Phone', direction: 'outbound', party: 'Resident', summary: 'Gave update' })
    expect(c.communications.at(-1).channel).toBe('Phone')
  })
})
