// Parse email intake in the browser. The task body is never rendered as HTML.
const blockTags = new Set(['P', 'DIV', 'LI', 'TR', 'TABLE', 'UL', 'OL', 'SECTION', 'ARTICLE', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE'])
const ignoredTags = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'LINK', 'META', 'TEMPLATE', 'NOSCRIPT', 'HEAD'])
const cleanText = (text) => text.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ')
  // eslint-disable-next-line no-control-regex -- remove unsafe controls from source text
  .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, '')

export function taskBodyText({ content = '', contentType = 'text' } = {}) {
  if (contentType !== 'html') return cleanText(content)
  // A detached template is inert, including images and links. Only text nodes are read.
  const template = document.createElement('template')
  template.innerHTML = content
  const parts = []
  function visit(node) {
    if (node.nodeType === 3) { parts.push(node.nodeValue); return }
    const tag = node.tagName?.toUpperCase()
    if (node.nodeType === 1 && ignoredTags.has(tag)) return
    if (node.nodeType === 1 && tag === 'BR') { parts.push('\n'); return }
    const block = blockTags.has(tag)
    if (block) parts.push('\n')
    for (const child of node.childNodes) visit(child)
    if (block) parts.push('\n')
    if (tag === 'TD' || tag === 'TH') parts.push(' ')
  }
  visit(template.content)
  return cleanText(parts.join('')).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

const fields = { 'message id': 'messageId', subject: 'subject', sender: 'sender', received: 'received' }
const emailAddress = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/
const isoTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i

export function parseEmailTask(body) {
  const text = taskBodyText(body)
  const lines = text.split('\n')
  const delimiter = lines.findIndex((line) => /^\s*email body\s*:/i.test(line))
  if (delimiter < 0) return null
  const metadata = {}
  for (const line of lines.slice(0, delimiter)) {
    if (!line.trim()) continue
    const match = /^\s*(Message ID|Subject|Sender|Received)\s*:\s*(.*)$/i.exec(line)
    if (!match) return null
    const key = fields[match[1].toLowerCase()]
    if (Object.hasOwn(metadata, key)) return null
    metadata[key] = match[2].trim()
  }
  // An explicit envelope with at least three distinct fields is required. A prefix or
  // a single matching label in an ordinary task is insufficient.
  const keys = Object.keys(metadata)
  if (keys.length < 3 || (!Object.hasOwn(metadata, 'messageId') &&
    !(emailAddress.test(metadata.sender ?? '') && isoTimestamp.test(metadata.received ?? '')))) return null
  const issues = []
  const valid = {
    messageId: (value) => /^[\x21-\x7e]{1,1024}$/.test(value),
    subject: (value) => Boolean(value),
    sender: (value) => emailAddress.test(value),
    received: (value) => isoTimestamp.test(value) && Number.isFinite(Date.parse(value)),
  }
  for (const key of Object.values(fields)) {
    if (!metadata[key]) issues.push({ field: key, reason: 'Missing' })
    else if (!valid[key](metadata[key])) issues.push({ field: key, reason: 'Requires review' })
  }
  const first = lines[delimiter].replace(/^\s*Email Body\s*:\s*/i, '')
  return { metadata, metadataIssues: issues, originalEmail: [first, ...lines.slice(delimiter + 1)].join('\n').trim(), originalText: text }
}

const boilerplate = [
  /^\s*\[?external(?: email| sender)\]?[:!]?\s*$/i,
  /^\s*(?:warning|caution|alert)\s*:\s*(?:this (?:is an external email|email originated from outside)|external (?:email|sender))/i,
  /^\s*this (?:email|message) (?:originated|was sent|comes) from outside (?:NYP|Nanyang Polytechnic|the organi[sz]ation|your organi[sz]ation)/i,
  /^\s*(?:you don['’]t often get email from|you do not often get email from|you haven['’]t received email from|this sender is unfamiliar)/i,
  /^\s*do not (?:click (?:on )?links|open attachments) unless you (?:recognise|recognize|know|trust) the sender/i,
  /^\s*(?:learn why this is important|report suspicious (?:email|message))\.?\s*$/i,
  /^\s*sent from my (?:iphone|ipad|android|mobile device)\s*$/i,
]

function stripKnownNypPrefaces(text) {
  return cleanText(text)
    .replace(/^\s*you (?:don['’]t|do not) often get email from\s+\S+?\.\s*learn why this is important(?:\s*\[https?:\/\/[^\]]+\])?\.?\s*/i, '')
    .replace(/^\s*(?:(?:caution|warning)\s*:\s*)?this (?:email|message) originated from outside (?:of )?(?:NYP Staff Email System|Nanyang Polytechnic|NYP)\.\s*/i, '')
    .replace(/^\s*do not click links or open attachments if you are unsure they are safe\.\s*/i, '')
}

// Only the exact, known NYP prefaces are removed when identifying an approved
// fixture. Arbitrary signatures, trailing text and instructions remain in the digest.
export async function emailTaskDigest(parsed, body) {
  if (!parsed || parsed.metadataIssues.length || !globalThis.crypto?.subtle) return null
  if (body?.contentType === 'html' && /<(?:script|iframe|object|embed|svg|math)\b|\bon\w+\s*=/i.test(body.content)) return null
  const normalize = (value) => value.replace(/\s+/g, ' ').trim()
  const subject = normalize(parsed.metadata.subject ?? '').replace(/^\[SyncAI-Test\]\s*/i, '')
  const input = JSON.stringify([subject, normalize(stripKnownNypPrefaces(parsed.originalEmail))])
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function cleanEmailForExtraction(text) {
  const lines = stripKnownNypPrefaces(text).split('\n')
  // Only remove an explicit signature separator or a recognisable legal footer.
  const footer = lines.findIndex((line) => /^\s*--\s*$/.test(line) ||
    /^\s*(?:confidentiality notice|disclaimer):\s*(?:this (?:email|message)|the information)/i.test(line))
  const operationalLabel = /\b(?:issue|location|concern|requested action|action requested)\s*:/i
  const hasOperationalText = (line) => operationalLabel.test(line) || sentenceAction.test(line) || issueWords.test(line)
  const safeFooter = footer >= 0 && !lines.slice(footer + 1).some(hasOperationalText)
  return (safeFooter ? lines.slice(0, footer) : lines)
    .filter((line) => hasOperationalText(line) || !boilerplate.some((pattern) => pattern.test(line)))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

const labelledPatterns = {
  issue: '(?:issue|reported issue)',
  location: 'location',
  concern: '(?:(?:reported|operational) +)?concern',
  requestedAction: '(?:requested action|action requested|action)',
}
const finding = (value, source) => value ? { value, source } : { value: null, source: 'missing' }
const sentenceAction = /^(?:please|kindly|could you|can you|we request)\b.*\b(?:arrange|inspect|repair|check|coordinate|replace|investigate|rectify|assess|fix|clean|follow up)\b/i
const issueWords = /\b(?:damaged|loose|broken|leak(?:ing)?|not working|blocked|cracked|faulty|out of order|not functioning|overflowing|water seepage)\b/i
const concernWords = /\b(?:risk|hazard|unsafe|safety concern|may cause|could cause)\b/i
const sentenceParts = (text) => text.split(/(?<=[.!?])\s+|\n+/).map((part) => part.trim()).filter(Boolean)
const signoff = /^(?:thank you|thanks|kind regards|best regards|regards|yours sincerely)[.!,:]?$/i

function readLabelledFields(text) {
  const definitions = Object.entries(labelledPatterns)
  const pattern = new RegExp('(?:^|\\s)(' + definitions.map(([, label]) => label).join('|') + ')\\s*:\\s*', 'gi')
  const matches = [...text.matchAll(pattern)]
  const result = {}
  for (const [index, match] of matches.entries()) {
    const key = definitions.find(([, label]) => new RegExp('^' + label + '$', 'i').test(match[1]))?.[0]
    if (!key || result[key]) continue
    const raw = text.slice(match.index + match[0].length, matches[index + 1]?.index ?? text.length).trim()
    const parts = sentenceParts(raw)
    const boundary = parts.findIndex((part) => signoff.test(part) || (key !== 'requestedAction' && sentenceAction.test(part)))
    const value = (boundary < 0 ? parts : parts.slice(0, boundary)).join(' ').trim()
    if (value) result[key] = value
  }
  return result
}

export function extractTaskEmail(parsed) {
  const clean = cleanEmailForExtraction(parsed.originalEmail)
  const labelled = readLabelledFields(clean)
  const sentences = sentenceParts(clean).filter((line) => !Object.values(labelledPatterns).some((p) => new RegExp('^' + p + '\\s*:', 'i').test(line)))
  const { issue: explicitIssue, location: explicitLocation, concern: explicitConcern, requestedAction: explicitAction } = labelled
  const issue = sentences.find((line) => issueWords.test(line) && !sentenceAction.test(line) && !concernWords.test(line))
  const locations = [...new Set(((parsed.metadata.subject ?? '') + '\n' + clean).match(/\bBlock\s+\d+[A-Z]?(?:\s*,?\s*(?:Level|Floor)\s+\d+[A-Z]?)?/gi) ?? [])]
  const specificLocations = locations.filter((value) => /\b(?:Level|Floor)\s+/i.test(value))
  const blocks = new Set(locations.map((value) => value.match(/^Block\s+\d+[A-Z]?/i)[0].toLowerCase()))
  const textLocation = blocks.size === 1 && specificLocations.length <= 1 ? specificLocations[0] ?? locations[0] : null
  const concern = sentences.find((line) => concernWords.test(line) && !sentenceAction.test(line))
  const action = sentences.find((line) => sentenceAction.test(line))
  const subject = (parsed.metadata.subject ?? '').replace(/^\s*\[SyncAI-Test\]\s*/i, '').trim()
  const result = {
    issue: finding(explicitIssue || issue, explicitIssue ? 'labelled' : 'email text'),
    location: finding(explicitLocation || textLocation, explicitLocation ? 'labelled' : 'email text'),
    concern: finding(explicitConcern || concern, explicitConcern ? 'labelled' : 'email text'),
    requestedAction: finding(explicitAction || action, explicitAction ? 'labelled' : 'email text'),
    suggestedTitle: finding((subject || explicitIssue || issue || '').slice(0, 160), 'suggested'),
  }
  return { fields: result, missingInformation: Object.entries(result).filter(([, item]) => !item.value).map(([key]) => key), cleanText: clean }
}
