import { useState } from 'react'
import {
  Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Field, MessageBar, MessageBarBody, Spinner, Textarea,
} from '@fluentui/react-components'
import { useT } from '../../lib/i18n.js'

export default function ArchiveCaseDialog({ kase, mode, onClose, onConfirm }) {
  const t = useT()
  const [reason, setReason] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  if (!kase) return null
  const cfg = {
    restore: {
      title: t('cases.restore.title', { case: kase.number }),
      lead: t('cases.restore.lead'),
      placeholder: t('cases.restore.placeholder'),
      confirm: t('cases.restore.confirm'),
      tone: 'primary',
    },
    cancel: {
      title: t('cases.cancel.title', { case: kase.number }),
      lead: t('cases.cancel.lead'),
      placeholder: t('cases.cancel.placeholder'),
      confirm: t('cases.cancel.confirm'),
      tone: 'danger',
    },
    reinstate: {
      title: t('cases.reinstate.title', { case: kase.number }),
      lead: t('cases.reinstate.lead'),
      placeholder: t('cases.reinstate.placeholder'),
      confirm: t('cases.reinstate.confirm'),
      tone: 'primary',
    },
    archive: {
      title: t('cases.archive.title', { case: kase.number }),
      lead: t('cases.archive.lead'),
      placeholder: t('cases.archive.placeholder'),
      confirm: t('cases.archive.confirm'),
      tone: 'primary',
    },
  }[mode] ?? {
    title: t('cases.archive.title', { case: kase.number }),
    lead: t('cases.archive.lead'),
    placeholder: t('cases.archive.placeholder'),
    confirm: t('cases.archive.confirm'),
    tone: 'primary',
  }

  async function submit(e) {
    e.preventDefault()
    if (busy) return
    if (!reason.trim()) return setError(t('cases.reasonRequired'))
    setBusy(true)
    setError(null)
    try {
      await onConfirm(kase.id, reason.trim(), kase.version)
      onClose()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(_e, d) => !d.open && !busy && onClose()}>
      <DialogSurface className="case-stage-dialog">
        <form onSubmit={submit} noValidate>
          <DialogBody>
            <DialogTitle>{cfg.title}</DialogTitle>
            <DialogContent>
              <p className="muted small">{cfg.lead}</p>
              <Field label={t('cases.reason')} required>
                <Textarea
                  value={reason}
                  onChange={(_e, d) => { setReason(d.value); setError(null) }}
                  maxLength={500}
                  resize="vertical"
                  placeholder={cfg.placeholder}
                />
              </Field>
              {error && <MessageBar intent="error" className="case-stage-check"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
            </DialogContent>
            <DialogActions>
              <Button appearance="secondary" onClick={onClose} disabled={busy}>{t('cases.cancel')}</Button>
              <Button
                appearance="primary"
                className={cfg.tone === 'danger' ? 'case-danger-btn' : undefined}
                type="submit"
                disabled={busy || !reason.trim()}
                icon={busy ? <Spinner size="tiny" /> : undefined}
              >
                {cfg.confirm}
              </Button>
            </DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  )
}
