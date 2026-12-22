import { useCallback, useEffect, useState } from 'react'
import { Badge, Button, Checkbox, Field, Input, MessageBar, MessageBarBody, Spinner } from '@fluentui/react-components'
import { Chat20Regular, CheckmarkCircle16Regular, PlugConnected20Regular, ShieldKeyhole16Regular } from '@fluentui/react-icons'
import { apiRequest } from '../lib/api.js'
import { useLocale, useT } from '../lib/i18n.js'
import { SINGAPORE } from '../lib/time.js'

function fmtTime(iso, locale) {
  if (!iso) return '—'
  return new Date(iso).toLocaleString(locale, { timeZone: SINGAPORE, dateStyle: 'medium', timeStyle: 'short' })
}

// Non-secret company WhatsApp Business integration panel for Settings:
// Admin sees status + editable non-secret org controls + connection check; Manager & Member see read-only operational status.
export function WhatsAppIntegrationCard({ me, getToken, onSaved }) {
  const t = useT()
  const locale = useLocale()
  const isAdmin = me?.role === 'admin' && me?.status === 'active'
  const [status, setStatus] = useState(null)
  const [loading, setLoading] = useState(Boolean(getToken))
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [saving, setSaving] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [form, setForm] = useState({
    displayPhoneNumber: '',
    businessDisplayName: 'EM Services / Town Council Operations Desk',
    aiDraftingEnabled: true,
    allowCustomerRepliesOnly: true,
  })

  const load = useCallback(async () => {
    if (typeof getToken !== 'function') {
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const data = await apiRequest(isAdmin ? '/admin/whatsapp/settings' : '/whatsapp/status', { getToken })
      setStatus(data)
      if (data) {
        setForm({
          displayPhoneNumber: data.displayPhoneNumber || '',
          businessDisplayName: data.businessDisplayName || 'EM Services / Town Council Operations Desk',
          aiDraftingEnabled: data.aiDraftingEnabled !== false,
          allowCustomerRepliesOnly: data.allowCustomerRepliesOnly !== false,
        })
      }
    } catch (err) {
      setError(err?.message || t('waSettings.offline'))
    } finally {
      setLoading(false)
    }
  }, [getToken, isAdmin, t])

  useEffect(() => {
    void load()
  }, [load])

  const saveSettings = async (e) => {
    e.preventDefault()
    if (!isAdmin || typeof getToken !== 'function') return
    setSaving(true)
    setError(null)
    setNotice(null)
    try {
      const updated = await apiRequest('/admin/whatsapp/settings', {
        method: 'PATCH',
        getToken,
        body: {
          displayPhoneNumber: form.displayPhoneNumber.trim(),
          businessDisplayName: form.businessDisplayName.trim(),
          aiDraftingEnabled: form.aiDraftingEnabled,
          allowCustomerRepliesOnly: form.allowCustomerRepliesOnly,
        },
      })
      setStatus(updated)
      setForm({
        displayPhoneNumber: updated?.displayPhoneNumber || '',
        businessDisplayName: updated?.businessDisplayName || 'EM Services / Town Council Operations Desk',
        aiDraftingEnabled: updated?.aiDraftingEnabled !== false,
        allowCustomerRepliesOnly: updated?.allowCustomerRepliesOnly !== false,
      })
      setNotice(t('waSettings.saved'))
      onSaved?.(t('waSettings.saved'))
    } catch (err) {
      setError(err?.message || t('err.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  const runVerify = async () => {
    if (!isAdmin || typeof getToken !== 'function') return
    setVerifying(true)
    setError(null)
    setNotice(null)
    try {
      const res = await apiRequest('/admin/whatsapp/verify', { method: 'POST', getToken, body: {} })
      if (res?.status) {
        setStatus(res.status)
        setForm((f) => ({
          ...f,
          displayPhoneNumber: res.status.displayPhoneNumber || f.displayPhoneNumber,
          businessDisplayName: res.status.businessDisplayName || f.businessDisplayName,
          aiDraftingEnabled: res.status.aiDraftingEnabled !== false,
          allowCustomerRepliesOnly: res.status.allowCustomerRepliesOnly !== false,
        }))
      }
      if (res?.check?.ok) {
        const label = res.check.verifiedName || res.check.displayPhoneNumber || 'WhatsApp Business'
        setNotice(t('waSettings.verifiedOk', { name: label }))
      } else {
        setError(res?.check?.message || t('waSettings.notConfigured'))
      }
    } catch (err) {
      setError(err?.message || t('waSettings.notConfigured'))
    } finally {
      setVerifying(false)
    }
  }

  const latestSyncAt = [status?.lastWebhookAt, status?.lastInboundAt, status?.lastOutboundAt, status?.lastVerifiedAt]
    .filter(Boolean)
    .sort((a, b) => new Date(b) - new Date(a))[0] ?? null

  return (
    <section className="panel cal-panel wa-settings-card" aria-labelledby="wa-settings-h">
      <div className="cal-head">
        <span className="card-icon" aria-hidden="true"><Chat20Regular /></span>
        <div className="cal-head-text">
          <h2 id="wa-settings-h">{t('waSettings.title')}</h2>
          <p className="muted">{isAdmin ? t('waSettings.leadAdmin') : t('waSettings.leadMember')}</p>
        </div>
        {!isAdmin && <Badge appearance="tint" color="subtle">{t('waSettings.readOnly')}</Badge>}
        {status && (
          <Badge appearance="tint" color={status.outboundConfigured ? 'success' : 'warning'} icon={<PlugConnected20Regular />}>
            {status.outboundConfigured ? t('waSettings.ready') : t('waSettings.notConfigured')}
          </Badge>
        )}
      </div>

      {loading && !status ? (
        <div className="cal-bar"><Spinner size="tiny" label={t('app.loading')} /></div>
      ) : (
        <>
          <dl className="wa-status-grid">
            <div>
              <dt>{t('waSettings.bizNumber')}</dt>
              <dd>{status?.displayPhoneNumber || (status?.outboundConfigured ? t('waSettings.configured') : t('waSettings.notSet'))}</dd>
            </div>
            <div>
              <dt>{t('waSettings.deskName')}</dt>
              <dd>{status?.businessDisplayName || 'EM Services / Town Council Operations Desk'}</dd>
            </div>
            <div>
              <dt>{t('waSettings.connectionStatus')}</dt>
              <dd>
                <Badge appearance="tint" color={status?.outboundConfigured ? 'success' : 'subtle'}>
                  {status?.outboundConfigured ? t('waSettings.ready') : t('waSettings.notConfigured')}
                </Badge>
              </dd>
            </div>
            <div>
              <dt>{t('waSettings.webhookStatus')}</dt>
              <dd>
                <Badge appearance="tint" color={status?.webhookReceiving ? 'brand' : status?.webhookConfigured ? 'warning' : 'subtle'}>
                  {status?.webhookReceiving ? t('waSettings.live') : status?.webhookConfigured ? t('waSettings.configured') : t('waSettings.offline')}
                </Badge>
              </dd>
            </div>
            <div>
              <dt>{t('waSettings.realtimeSync')}</dt>
              <dd>
                <Badge appearance="tint" color={status?.realtimeSync?.listening ? 'success' : 'subtle'}>
                  {status?.realtimeSync?.listening ? t('waSettings.sseLive') : t('waSettings.polling')}
                </Badge>
              </dd>
            </div>
            <div>
              <dt>{t('waSettings.lastSync')}</dt>
              <dd>{fmtTime(latestSyncAt, locale)}</dd>
            </div>
          </dl>

          {status?.lastErrorMessage && (
            <MessageBar intent="warning" className="cal-error">
              <MessageBarBody>{status.lastErrorMessage}</MessageBarBody>
            </MessageBar>
          )}
          {error && (
            <MessageBar intent="error" className="cal-error">
              <MessageBarBody>{error}</MessageBarBody>
            </MessageBar>
          )}
          {notice && (
            <MessageBar intent="success" className="cal-error">
              <MessageBarBody>{notice}</MessageBarBody>
            </MessageBar>
          )}

          {isAdmin && (
            <form className="wa-settings-form" onSubmit={saveSettings}>
              <div className="wa-settings-fields">
                <Field label={t('waSettings.deskName')} required>
                  <Input
                    value={form.businessDisplayName}
                    maxLength={120}
                    required
                    onChange={(_e, d) => setForm((f) => ({ ...f, businessDisplayName: d.value }))}
                  />
                </Field>
                <Field label={t('waSettings.bizNumber')}>
                  <Input
                    value={form.displayPhoneNumber}
                    maxLength={40}
                    placeholder={t('waSettings.bizNumberPlaceholder')}
                    onChange={(_e, d) => setForm((f) => ({ ...f, displayPhoneNumber: d.value }))}
                  />
                </Field>
              </div>
              <div className="wa-settings-checks">
                <Checkbox
                  checked={form.aiDraftingEnabled}
                  onChange={(_e, d) => setForm((f) => ({ ...f, aiDraftingEnabled: Boolean(d.checked) }))}
                  label={t('waSettings.allowAiDraft')}
                />
                <span className="small muted">{t('waSettings.customerWindowNote')}</span>
              </div>
              <div className="cal-bar">
                <span className="cal-bar-text small muted">
                  <ShieldKeyhole16Regular aria-hidden="true" /> {t('waSettings.secretNote')}
                </span>
                <Button
                  type="button"
                  appearance="secondary"
                  icon={<CheckmarkCircle16Regular />}
                  disabled={verifying || saving}
                  onClick={runVerify}
                >
                  {verifying ? t('waSettings.verifying') : t('waSettings.verify')}
                </Button>
                <Button type="submit" appearance="primary" disabled={saving || verifying || !form.businessDisplayName.trim()}>
                  {saving ? t('waSettings.saving') : t('waSettings.save')}
                </Button>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  )
}
export default WhatsAppIntegrationCard
