// Private, bounded attachment validation and multipart parsing for Case Evidence.
// Never trusts file extensions alone: checks magic bytes / UTF-8 text safety, blocks executable and active
// web formats (HTML/SVG/scripts), bounds size to 5 MB, and generates safe download filenames.
import { createHash } from 'node:crypto'
import path from 'node:path'
import { RuleError } from './teams.js'

export const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024 // 5 MB
const MAX_MULTIPART_BYTES = MAX_EVIDENCE_BYTES + 256 * 1024

const UNSAFE_EXTENSIONS = new Set([
  '.exe', '.dll', '.bat', '.cmd', '.com', '.msi', '.ps1', '.vbs', '.vbe', '.js', '.jse', '.mjs', '.cjs',
  '.wsf', '.wsh', '.scr', '.pif', '.sh', '.bash', '.zsh', '.php', '.phtml', '.asp', '.aspx', '.jsp',
  '.html', '.htm', '.xhtml', '.svg', '.svgz', '.xml', '.jar', '.apk', '.dmg', '.app', '.deb', '.rpm',
])

const EXT_FOR_MIME = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
  'text/plain': '.txt',
}

const EXPECTED_MIME_FOR_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.log': 'text/plain',
  '.csv': 'text/plain',
}

export function sanitizeFileName(rawName, fallbackExt = '') {
  const base = path.basename(String(rawName || '').replace(/\\/g, '/'))
  const cleaned = base
    .replace(/[\x00-\x1f\x7f"<>|:*?/\\]/g, '')
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 120)
  if (!cleaned) return `attachment${fallbackExt}`
  return cleaned
}

export function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function sniffBinaryMime(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) return 'image/png'
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) return 'image/webp'
  if (buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf'
  return null
}

function isSafePlainText(buf) {
  if (buf.includes(0)) return false
  let text
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    return false
  }
  const head = text.trimStart().slice(0, 128).toLowerCase()
  if (/^(<!doctype|<html|<script|<svg|<\?xml|<\?php)/.test(head)) return false
  if (/<script[\s>]/i.test(text)) return false
  return true
}

// Validates uploaded file bytes, extension, MIME type, and bounds. Returns normalized metadata + Buffer.
export function validateEvidenceFile({ buffer, originalName, declaredType }) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new RuleError(400, 'empty_file', 'Select a non-empty file to upload.')
  }
  if (buffer.length > MAX_EVIDENCE_BYTES) {
    throw new RuleError(413, 'file_too_large', 'Attachment must be 5 MB or smaller.')
  }
  const ext = path.extname(String(originalName || '')).toLowerCase()
  if (UNSAFE_EXTENSIONS.has(ext)) {
    throw new RuleError(400, 'unsafe_file_type', 'Executable, script, HTML and SVG files are not permitted.')
  }

  let detectedMime = sniffBinaryMime(buffer)
  const normDeclared = String(declaredType || '').split(';')[0].trim().toLowerCase()
  if (!detectedMime) {
    const textHint = !normDeclared || normDeclared === 'text/plain' || normDeclared === 'text/csv' || normDeclared === 'application/octet-stream'
    if (textHint && ['.txt', '.log', '.csv', ''].includes(ext) && isSafePlainText(buffer)) {
      detectedMime = 'text/plain'
    }
  }
  if (!detectedMime) {
    throw new RuleError(400, 'invalid_file_type', 'Only verified JPEG, PNG, WebP, PDF or plain text files are supported.')
  }
  if (ext && EXPECTED_MIME_FOR_EXT[ext] && EXPECTED_MIME_FOR_EXT[ext] !== detectedMime) {
    throw new RuleError(400, 'file_mismatch', 'The file contents do not match its file extension.')
  }
  if (normDeclared && normDeclared !== 'application/octet-stream' && normDeclared !== 'text/csv' && normDeclared !== detectedMime) {
    throw new RuleError(400, 'file_mismatch', 'The file contents do not match the declared media type.')
  }

  const fileName = sanitizeFileName(originalName, EXT_FOR_MIME[detectedMime] || '')
  const sha256 = createHash('sha256').update(buffer).digest('hex')
  return {
    fileName,
    contentType: detectedMime,
    sizeBytes: buffer.length,
    sizeLabel: formatFileSize(buffer.length),
    sha256,
    data: buffer,
  }
}

// Reads a bounded multipart/form-data request body without loading oversized uploads into memory.
export async function readMultipartFormData(req) {
  const contentType = req.get('content-type') || ''
  if (!/^multipart\/form-data\b/i.test(contentType)) {
    throw new RuleError(415, 'unsupported_media_type', 'Send uploads as multipart/form-data.')
  }
  const contentLength = Number(req.get('content-length'))
  if (Number.isFinite(contentLength) && contentLength > MAX_MULTIPART_BYTES) {
    throw new RuleError(413, 'file_too_large', 'Attachment must be 5 MB or smaller.')
  }
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > MAX_MULTIPART_BYTES) {
      throw new RuleError(413, 'file_too_large', 'Attachment must be 5 MB or smaller.')
    }
    chunks.push(chunk)
  }
  const body = Buffer.concat(chunks)
  try {
    return await new Request('http://localhost/upload', {
      method: 'POST',
      headers: { 'content-type': contentType },
      body,
    }).formData()
  } catch {
    throw new RuleError(400, 'invalid_multipart', 'The uploaded form data could not be read.')
  }
}
