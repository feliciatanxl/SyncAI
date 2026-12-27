import { useState } from 'react'
import {
  Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Field, Input, MessageBar, MessageBarBody, Select, Spinner, Textarea,
} from '@fluentui/react-components'
import { useT } from '../../lib/i18n.js'
import { URGENCIES } from './caseLogic.js'

const REQUIRED = ['title', 'category', 'description', 'estate', 'location', 'urgency', 'deadline']
const toLocalInput = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
const toIso = (local) => (local ? new Date(local).toISOString() : null)

export default function EditCaseDialog({ kase, categories, onClose, onSave, onReload }) {
  const t = useT()
  const [form, setForm] = useState(() => ({
    title: kase?.title ?? '',
    category: kase?.category ?? '',
    description: kase?.description ?? '',
    estate: kase?.estate ?? '',
    block: kase?.block ?? '',
    location: kase?.unit ?? '',
    urgency: kase?.urgency ?? 'medium',
    deadline: toLocalInput(kase?.deadline),
    followUpDue: toLocalInput(kase?.followUpDue),
    reason: '',
  }))
  const [missing, setMissing] = useState([])
  const [error, setError] = useState(null)
  const [conflict, setConflict] = useState(false)
  const [busy, setBusy] = useState(false)

  if (!kase) return null

  const consequentialChanged =
    form.urgency !== (kase.urgency ?? 'medium') ||
    form.deadline !== toLocalInput(kase.deadline) ||
    form.followUpDue !== toLocalInput(kase.followUpDue)

  const set = (key) => (_e, d) => {
    setForm((f) => ({ ...f, [key]: d.value }))
    setMissing((m) => m.filter((k) => k !== key))
    setError(null)
  }

  async function submit(e) {
    e.preventDefault()
    if (busy) return
    const gaps = REQUIRED.filter((k) => !String(form[k]).trim())
    if (consequentialChanged && !form.reason.trim()) gaps.push('reason')
    if (gaps.length) return setMissing(gaps)

    setBusy(true)
    setError(null)
    setConflict(false)
    try {
      await onSave(kase.id, {
        title: form.title.trim(),
        category: form.category,
        description: form.description.trim(),
        estate: form.estate.trim(),
        block: form.block.trim(),
        location: form.location.trim(),
        urgency: form.urgency,
        deadline: toIso(form.deadline),
        followUpDue: toIso(form.followUpDue),
        reason: form.reason.trim(),
        expectedVersion: kase.version,
      })
      onClose()
    } catch (err) {
      if (err.status === 409 && err.body?.code === 'concurrent_modification') setConflict(true)
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const field = (key, label, control, { required = REQUIRED.includes(key), ...extra } = {}) => (
    <Field label={label} required={required} validationMessage={missing.includes(key) ? t('cases.create.required') : undefined} {...extra}>
      {control}
    </Field>
  )

  return (
    <Dialog open onOpenChange={(_e, d) => !d.open && !busy && onClose()}>
      <DialogSurface className="case-create-dialog">
        <form onSubmit={submit} noValidate>
          <DialogBody>
            <DialogTitle>{t('cases.edit.title', { case: kase.number })}</DialogTitle>
            <DialogContent>
              <p className="muted small">{t('cases.edit.lead')}</p>
              <div className="case-create-grid">
                {field('title', t('cases.create.f.title'), <Input value={form.title} onChange={set('title')} maxLength={200} />, { className: 'span-2' })}
                {field('category', t('cases.create.f.category'), (
                  <Select value={form.category} onChange={set('category')}>
                    {!categories.includes(form.category) && form.category && <option value={form.category}>{form.category}</option>}
                    {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                  </Select>
                ))}
                {field('urgency', t('cases.create.f.urgency'), (
                  <Select value={form.urgency} onChange={set('urgency')}>
                    {URGENCIES.map((u) => <option key={u} value={u}>{t(`cases.urgency.${u}`)}</option>)}
                  </Select>
                ))}
                {field('description', t('cases.create.f.description'), <Textarea value={form.description} onChange={set('description')} maxLength={2000} resize="vertical" />, { className: 'span-2' })}
                {field('estate', t('cases.create.f.estate'), <Input value={form.estate} onChange={set('estate')} maxLength={80} />)}
                {field('block', t('cases.create.f.block'), <Input value={form.block} onChange={set('block')} maxLength={80} />, { required: false })}
                {field('location', t('cases.create.f.location'), <Input value={form.location} onChange={set('location')} maxLength={120} />, { className: 'span-2' })}
                {field('deadline', t('cases.create.f.deadline'), <Input type="datetime-local" value={form.deadline} onChange={set('deadline')} />)}
                {field('followUpDue', t('cases.create.f.followUp'), <Input type="datetime-local" value={form.followUpDue} onChange={set('followUpDue')} />, { required: false })}
                {field(
                  'reason',
                  consequentialChanged ? t('cases.edit.reasonRequired') : t('cases.reasonOptional'),
                  <Textarea value={form.reason} onChange={set('reason')} maxLength={500} resize="vertical" placeholder={t('cases.edit.reasonPlaceholder')} />,
                  { required: consequentialChanged, className: 'span-2' },
                )}
              </div>
              {error && (
                <MessageBar intent="error" className="case-stage-check" layout="multiline">
                  <MessageBarBody>{error}</MessageBarBody>
                  {conflict && onReload && (
                    <Button size="small" onClick={() => { onReload(); onClose() }}>{t('cases.edit.reload')}</Button>
                  )}
                </MessageBar>
              )}
            </DialogContent>
            <DialogActions>
              <Button appearance="secondary" onClick={onClose} disabled={busy}>{t('cases.cancel')}</Button>
              <Button appearance="primary" type="submit" disabled={busy} icon={busy ? <Spinner size="tiny" /> : undefined}>
                {busy ? t('cases.create.saving') : t('cases.edit.save')}
              </Button>
            </DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  )
}
