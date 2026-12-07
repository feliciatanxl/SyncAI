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
  const isRestore = mode === 'restore'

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
            <DialogTitle>{t(isRestore ? 'cases.restore.title' : 'cases.archive.title', { case: kase.number })}</DialogTitle>
            <DialogContent>
              <p className="muted small">{t(isRestore ? 'cases.restore.lead' : 'cases.archive.lead')}</p>
              <Field label={t('cases.reason')} required>
                <Textarea
                  value={reason}
                  onChange={(_e, d) => { setReason(d.value); setError(null) }}
                  maxLength={500}
                  resize="vertical"
                  placeholder={t(isRestore ? 'cases.restore.placeholder' : 'cases.archive.placeholder')}
                />
              </Field>
              {error && <MessageBar intent="error" className="case-stage-check"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
            </DialogContent>
            <DialogActions>
              <Button appearance="secondary" onClick={onClose} disabled={busy}>{t('cases.cancel')}</Button>
              <Button appearance="primary" type="submit" disabled={busy || !reason.trim()} icon={busy ? <Spinner size="tiny" /> : undefined}>
                {t(isRestore ? 'cases.restore.confirm' : 'cases.archive.confirm')}
              </Button>
            </DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  )
}
