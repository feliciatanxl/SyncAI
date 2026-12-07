import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { MAX_EVIDENCE_BYTES, sanitizeFileName, validateEvidenceFile } from '../src/evidenceFiles.js'

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00])
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
const PDF_MAGIC = Buffer.from('%PDF-1.7\n%test\n', 'utf8')

describe('evidence file validation', () => {
  test('accepts genuine PNG, JPEG, PDF and safe plain text files', () => {
    assert.equal(validateEvidenceFile({ buffer: PNG_MAGIC, originalName: '../seepage.png', declaredType: 'image/png' }).contentType, 'image/png')
    assert.equal(validateEvidenceFile({ buffer: JPEG_MAGIC, originalName: 'photo.jpg', declaredType: 'image/jpeg' }).contentType, 'image/jpeg')
    assert.equal(validateEvidenceFile({ buffer: PDF_MAGIC, originalName: 'report.pdf', declaredType: 'application/pdf' }).contentType, 'application/pdf')
    assert.equal(validateEvidenceFile({ buffer: Buffer.from('Moisture meter: 18%\n', 'utf8'), originalName: 'log.txt', declaredType: 'text/plain' }).contentType, 'text/plain')
  })

  test('rejects disguised files, unsafe extensions, HTML/SVG and oversized payloads', () => {
    // EXE masquerading as PNG
    assert.throws(() => validateEvidenceFile({ buffer: Buffer.from('MZ\x90\x00'), originalName: 'fake.png', declaredType: 'image/png' }), { status: 400 })
    // PDF renamed to .jpg
    assert.throws(() => validateEvidenceFile({ buffer: PDF_MAGIC, originalName: 'sneaky.jpg', declaredType: 'image/jpeg' }), { status: 400 })
    // Blocked executable / script / active web extensions
    for (const name of ['payload.exe', 'script.js', 'page.html', 'vector.svg', 'run.ps1', 'macro.sh']) {
      assert.throws(() => validateEvidenceFile({ buffer: Buffer.from('test'), originalName: name, declaredType: 'text/plain' }), { status: 400 }, name)
    }
    // HTML / script disguised in .txt
    assert.throws(() => validateEvidenceFile({ buffer: Buffer.from('<html><script>alert(1)</script></html>'), originalName: 'notes.txt', declaredType: 'text/plain' }), { status: 400 })
    // Empty file
    assert.throws(() => validateEvidenceFile({ buffer: Buffer.alloc(0), originalName: 'empty.txt', declaredType: 'text/plain' }), { status: 400 })
    // Over 5 MB
    assert.throws(() => validateEvidenceFile({ buffer: Buffer.alloc(MAX_EVIDENCE_BYTES + 1, 0x41), originalName: 'big.txt', declaredType: 'text/plain' }), { status: 413 })
  })

  test('sanitizes filenames against path traversal and header injection', () => {
    assert.equal(sanitizeFileName('../../etc/passwd'), 'passwd')
    assert.equal(sanitizeFileName('C:\\fakepath\\my "bad"\r\nfile.pdf'), 'my_badfile.pdf')
    assert.equal(sanitizeFileName('....', '.png'), 'attachment.png')
  })
})
