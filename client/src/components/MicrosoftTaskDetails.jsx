import { useEffect, useMemo, useState } from 'react'
import { Badge, Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Spinner } from '@fluentui/react-components'
import { GRAPH_SCOPES } from '../auth/msal.js'
import { errorInfo, formatDue, getTaskDetails } from '../lib/graph.js'
import { useLocale, useT } from '../lib/i18n.js'
import { extractTaskEmail, parseEmailTask, taskBodyText } from '../lib/taskEmail.js'
import GraphErrorBar from './GraphErrorBar.jsx'
import EmailTaskAdvice from './EmailTaskAdvice.jsx'
import { EmailImportReview } from './EmailPlanningReview.jsx'
import { apiRequest } from '../lib/api.js'
import { emailImportState } from '../lib/emailPlanning.js'

const fieldLabels = {
  issue: 'Issue', location: 'Location', concern: 'Reported concern',
  requestedAction: 'Requested action', suggestedTitle: 'Suggested duty title',
}
const metadataLabels = { messageId: 'Message ID', subject: 'Subject', sender: 'Sender', received: 'Received' }
const sourceLabels = { labelled: 'Sender-labelled', 'email text': 'From email text', suggested: 'Suggested by SyncAI' }

function Detail({ label, value }) {
  return <div className="todo-detail-pair"><dt>{label}</dt><dd>{value || 'Not specified'}</dd></div>
}

export default function MicrosoftTaskDetails({ task, listId, listName, tokenFor, getToken, me, onOpenPlan, onClose }) {
  const t = useT()
  const locale = useLocale()
  const [result, setResult] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [detailVersion, setDetailVersion] = useState(0)
  const [eligible, setEligible] = useState(false)
  const [advice, setAdvice] = useState(null)
  const [review, setReview] = useState(false)
  const [importStatus, setImportStatus] = useState(null)
  const [importError, setImportError] = useState('')
  const [importRefresh, setImportRefresh] = useState(0)
  const importState = emailImportState(importStatus)
  const taskId = task.id
  useEffect(() => {
    const controller = new AbortController()
    getTaskDetails({ getToken: tokenFor(GRAPH_SCOPES.tasks), listId, taskId, signal: controller.signal }).then(
      (data) => { if (!controller.signal.aborted) setResult({ data }) },
      (error) => { if (!controller.signal.aborted) setResult({ error: errorInfo(error) }) },
    )
    return () => controller.abort()
  }, [tokenFor, listId, taskId, attempt])

  const data = result?.data
  const parsed = useMemo(() => data ? parseEmailTask(data.body) : null, [data])
  const extracted = parsed ? extractTaskEmail(parsed) : null
  const formatTimestamp = (value) => value?.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })

  useEffect(() => {
    if (me?.role !== 'member' || !data || !getToken) return
    const controller = new AbortController()
    const query = new URLSearchParams({ listId: data.listId, taskId: data.id })
    apiRequest('/planning/email-imports/status?' + query, { getToken, signal: controller.signal }).then(
      (response) => { if (!controller.signal.aborted) { setImportStatus(response.import); setImportError('') } },
      (error) => { if (!controller.signal.aborted) setImportError(error.message) },
    )
    return () => controller.abort()
  }, [me?.role, data, getToken, importRefresh])
  if (review && data && extracted) return <EmailImportReview data={data} extracted={extracted} advice={advice} me={me}
    getToken={getToken} tokenFor={tokenFor} onClose={() => setReview(false)}
    onSubmitted={(result) => { setImportStatus(result); setReview(false); setImportRefresh((value) => value + 1) }} />
  return (
    <Dialog open onOpenChange={(_, state) => { if (!state.open) onClose() }}>
      <DialogSurface className="todo-detail-dialog">
        <DialogBody>
          <DialogTitle>{data?.title ?? task.title ?? t('cal.untitled')}</DialogTitle>
          <DialogContent className="todo-detail-content">
            {!result && <Spinner label="Reading task details…" />}
            {result?.error && <>
              <GraphErrorBar error={result.error} />
              <Button onClick={() => { setResult(null); setAttempt((value) => value + 1) }}>Try again</Button>
            </>}
            {data && <>
              <div className="todo-detail-source">
                <span>{parsed ? 'Email-generated task · Source-reported' : 'Microsoft To Do task'}</span>
                <Badge appearance="tint">{t('todo.status.' + data.status)}</Badge>
              </div>
              <dl className="todo-overview">
                <Detail label="Importance" value={t('todo.importance.' + data.importance)} />
                <Detail label="Due date" value={formatDue(data, locale) ?? t('todo.noDue')} />
              </dl>
              {extracted ? (
                <section className="todo-extraction" aria-labelledby="todo-extraction-heading">
                  <h3 id="todo-extraction-heading">Extracted operational information</h3>
                  <dl className="todo-extraction-fields">
                    {Object.entries(extracted.fields).map(([key, item]) => (
                      <div className="todo-extraction-field" key={key}>
                        <dt>{fieldLabels[key]}</dt><dd>{item.value ?? 'Not specified'}
                          {item.value && <small>{sourceLabels[item.source]}</small>}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  {extracted.missingInformation.length > 0 && (
                    <div className="todo-missing"><strong>Missing information</strong>
                      <p>{extracted.missingInformation.map((key) => fieldLabels[key]).join(', ')}</p></div>
                  )}
                </section>
              ) : (
                <section className="todo-extraction">
                  <h3>Task notes</h3>
                  <pre className="todo-original-text">{taskBodyText(data.body) || 'No task body available.'}</pre>
                </section>
              )}
              {result.changed && <p className="todo-advice-caption" role="status">The Microsoft task changed during analysis. Details have been refreshed for a new review.</p>}
              {parsed && <EmailTaskAdvice key={detailVersion} data={data} parsed={parsed} tokenFor={tokenFor} getToken={getToken}
                onEligible={setEligible} onReview={setAdvice} initialAdvice={advice} onTaskChanged={(next) => { setEligible(false); setAdvice(null); setResult({ data: next, changed: true }); setDetailVersion((version) => version + 1) }} />}
              {parsed && <details className="todo-disclosure">
                <summary>Original email</summary>
                <pre className="todo-original-text">{parsed.originalEmail || 'No email body available.'}</pre>
              </details>}
              <details className="todo-disclosure">
                <summary>Source metadata</summary>
                {parsed && <p className="todo-source-caption">Email metadata is reported by the source task and requires verification.</p>}
                <dl className="todo-metadata">
                  {parsed && <>
                    {Object.entries(metadataLabels).map(([key, label]) => (
                      <Detail key={key} label={label} value={parsed.metadata[key]} />
                    ))}
                  </>}
                  <Detail label="Task list" value={listName} />
                  <Detail label="Task ID" value={data.id} />
                  <Detail label="List ID" value={data.listId} />
                  <Detail label="Created" value={formatTimestamp(data.createdAt)} />
                  <Detail label="Last modified" value={formatTimestamp(data.modifiedAt)} />
                  <Detail label="Body content type" value={data.body.contentType} />
                </dl>
                {parsed?.metadataIssues.length > 0 && <div className="todo-missing">
                  {parsed.metadataIssues.map(({ field, reason }) => <p key={field}>{metadataLabels[field]} · {reason}</p>)}
                </div>}
                <details className="todo-disclosure todo-original-task">
                  <summary>Original task body</summary>
                  <pre className="todo-original-text">{data.body.content || 'No task body available.'}</pre>
                </details>
              </details>
            </>}
          </DialogContent>
          <DialogActions className="todo-detail-actions">
            <Button onClick={onClose}>Close</Button>
            {parsed && me?.role === 'member' && <>
              {importState ? <><Badge color={importState.color}>{importState.label}</Badge>
                {importState.kind === 'imported' && importStatus.assignmentId && <Button onClick={() => onOpenPlan?.(importStatus)}>Open duty in My Plan</Button>}
                {importState.reason && <span className="todo-advice-caption todo-rejection-reason">Manager reason: {importState.reason}</span>}</> :
                <Button appearance="primary" disabled={!eligible || !data?.modifiedAt || Boolean(importError)}
                  title={!eligible ? 'Only approved synthetic email fixtures can be imported.' : undefined} onClick={() => setReview(true)}>Add to My Plan</Button>}
              {importState?.kind !== 'rejected' && importStatus?.duplicateDecision === 'no_matches' && <span className="todo-advice-caption">No potential related duties found in the submission review.</span>}
              {importError && <span role="alert" className="todo-advice-caption">{importError}</span>}
            </>}
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  )
}
