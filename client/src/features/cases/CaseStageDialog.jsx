import { useState } from 'react'
import {
  Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Field, MessageBar, MessageBarBody, Radio, RadioGroup, Spinner, Textarea,
} from '@fluentui/react-components'
import { useT } from '../../lib/i18n.js'
import { caseStage, checkTransition, WORKFLOW_STAGES } from './caseLogic.js'

// Move a case to another stage. Every option shows whether it's allowed and why, before anything is sent;
// the server checks again, and approval-gated transitions are disabled with an explanation when Approvals & Audit is not connected.
export default function CaseStageDialog({ kase, me, managedOfficerIds, integrations, initialTarget = '', onClose, onSubmit }) {
  const t = useT()
  const current = kase ? caseStage(kase) : null
  const [target, setTarget] = useState(initialTarget)
  const [reason, setReason] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const evalTransition = (s) => {
    const raw = checkTransition(kase, s, me, managedOfficerIds)
    const approvalsReady = integrations?.approvalsApi !== false
    if (!approvalsReady && raw.needsApproval) {
      return { allowed: false, message: t('cases.approvalsUnavailable') }
    }
    if (!approvalsReady && current === 'closed') {
      return { allowed: false, message: t('cases.approvalsUnavailable') }
    }
    return raw
  }

  const check = kase && target ? evalTransition(target) : null

  async function submit(e) {
    e.preventDefault()
    if (!check?.allowed || busy) return
    if (check.needsReason && !reason.trim()) return setError(t('cases.reasonRequired'))
    setBusy(true)
    setError(null)
    try {
      await onSubmit(kase.id, target, reason, kase.version)
      onClose()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={Boolean(kase)} onOpenChange={(_e, d) => !d.open && !busy && onClose()}>
      <DialogSurface className="case-stage-dialog">
        {kase && (
          <form onSubmit={submit}>
            <DialogBody>
              <DialogTitle>{t('cases.moveTitle', { case: kase.number })}</DialogTitle>
              <DialogContent>
                <p className="muted small">{kase.title} · {t('cases.currentStage', { stage: t(`cases.stage.${current}`) })}</p>
                <RadioGroup value={target} onChange={(_e, d) => { setTarget(d.value); setError(null) }} aria-label={t('cases.moveTarget')}>
                  {WORKFLOW_STAGES.filter((s) => s !== current).map((s) => {
                    const c = evalTransition(s)
                    return (
                      <Radio key={s} value={s} label={<span>{t(`cases.stage.${s}`)}{!c.allowed && <span className="muted small"> — {t('cases.notAllowed')}</span>}</span>} />
                    )
                  })}
                </RadioGroup>
                {check && (
                  <MessageBar intent={check.allowed ? (check.needsApproval ? 'warning' : 'info') : 'error'} className="case-stage-check">
                    <MessageBarBody>{check.message || t('cases.allowed')}</MessageBarBody>
                  </MessageBar>
                )}
                {check?.allowed && (
                  <Field label={check.needsReason ? t('cases.reason') : t('cases.reasonOptional')} required={check.needsReason}>
                    <Textarea value={reason} onChange={(_e, d) => setReason(d.value)} resize="vertical" />
                  </Field>
                )}
                {error && <MessageBar intent="error" className="case-stage-check"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
              </DialogContent>
              <DialogActions>
                <Button appearance="secondary" onClick={onClose} disabled={busy}>{t('cases.cancel')}</Button>
                <Button appearance="primary" type="submit" disabled={!check?.allowed || busy} icon={busy ? <Spinner size="tiny" /> : undefined}>
                  {check?.needsApproval ? t('cases.requestClosure') : t('cases.confirmMove')}
                </Button>
              </DialogActions>
            </DialogBody>
          </form>
        )}
      </DialogSurface>
    </Dialog>
  )
}
