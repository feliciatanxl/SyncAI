import { createRemoteJWKSet, decodeJwt, decodeProtectedHeader, jwtVerify } from 'jose'

const COMMON_JWKS_URL = 'https://login.microsoftonline.com/common/discovery/v2.0/keys'
const JWKS = createRemoteJWKSet(new URL(COMMON_JWKS_URL))

const JWKS_NETWORK_CODES = new Set([
  'ERR_JWKS_TIMEOUT',
  'ERR_JWKS_INVALID',
  'ERR_JWKS_MULTIPLE_MATCHING_KEYS',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
])

export class AuthError extends Error {
  constructor({ status = 401, code = 'token_invalid', message = 'Your sign-in has expired or is not valid. Sign in again.', diagnostic = null } = {}) {
    super(message)
    this.name = 'AuthError'
    this.status = status
    this.code = code
    this.diagnostic = diagnostic
  }
}

const toIso = (sec) => (typeof sec === 'number' && Number.isFinite(sec) ? new Date(sec * 1000).toISOString() : null)

function sanitizeErrorMessage(msg) {
  if (typeof msg !== 'string' || !msg.trim()) return null
  return msg.replace(/[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[redacted-jwt]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240)
}

/**
 * Extracts strictly non-secret, non-PII metadata from a bearer token for server diagnostics.
 * Never includes the raw token, signature, email, preferred_username, name, or objectId.
 */
export function inspectTokenDiagnostics(token, { clientId = '', allowedTenants = [] } = {}) {
  const normalizedAllowed = allowedTenants.map((t) => String(t).trim().toLowerCase()).filter(Boolean)
  const segments = typeof token === 'string' ? token.split('.') : []
  let header = null
  let payload = null

  if (typeof token === 'string' && segments.length === 3) {
    try { header = decodeProtectedHeader(token) } catch { header = null }
    try { payload = decodeJwt(token) } catch { payload = null }
  }

  const nowSec = Math.floor(Date.now() / 1000)
  const tid = typeof payload?.tid === 'string' ? payload.tid : null
  const aud = payload?.aud ?? null
  const iss = typeof payload?.iss === 'string' ? payload.iss : null
  const ver = payload?.ver !== undefined ? String(payload.ver) : null
  const exp = typeof payload?.exp === 'number' ? payload.exp : null
  const nbf = typeof payload?.nbf === 'number' ? payload.nbf : null
  const iat = typeof payload?.iat === 'number' ? payload.iat : null

  const expectedAudiences = clientId ? [clientId, `api://${clientId}`] : []
  const expectedIssuerV2 = tid ? `https://login.microsoftonline.com/${tid}/v2.0` : null
  const expectedIssuerV1 = tid ? `https://sts.windows.net/${tid}/` : null
  const audList = Array.isArray(aud) ? aud : aud ? [aud] : []
  const tenantAllowed = !normalizedAllowed.length || (Boolean(tid) && normalizedAllowed.includes(tid.toLowerCase()))

  return {
    tokenLength: typeof token === 'string' ? token.length : 0,
    segmentCount: segments.length,
    isCompactJwt: segments.length === 3 && Boolean(header) && Boolean(payload),
    alg: header?.alg ?? null,
    typ: header?.typ ?? null,
    kid: header?.kid ?? null,
    ver,
    idtyp: payload?.idtyp ?? null,
    tid: tid ?? null,
    iss,
    aud,
    scp: typeof payload?.scp === 'string' ? payload.scp : null,
    roles: Array.isArray(payload?.roles) ? payload.roles : null,
    hasOid: Boolean(payload?.oid),
    hasSub: Boolean(payload?.sub),
    iatIso: toIso(iat),
    nbfIso: toIso(nbf),
    expIso: toIso(exp),
    nowIso: toIso(nowSec),
    expiredBySec: exp !== null ? nowSec - exp : null,
    notBeforeInSec: nbf !== null ? nbf - nowSec : null,
    expectedClientId: clientId || null,
    expectedAudiences,
    expectedIssuerV2,
    expectedIssuerV1,
    allowedTenantsCount: normalizedAllowed.length,
    checks: {
      structure: segments.length === 3 && Boolean(payload) ? 'pass' : 'fail',
      tenantPresence: tid ? 'pass' : 'fail',
      tenantAllowlist: tenantAllowed ? 'pass' : 'fail',
      tokenVersion: ver === '2.0' ? 'pass' : ver ? `mismatch:${ver}` : 'missing',
      audience: audList.some((a) => expectedAudiences.includes(a)) ? 'pass' : audList.length ? 'mismatch' : 'missing',
      issuer: expectedIssuerV2 && iss === expectedIssuerV2 ? 'pass' : expectedIssuerV1 && iss === expectedIssuerV1 ? 'mismatch:v1_issuer' : iss ? 'mismatch' : 'missing',
      expiration: exp === null ? 'missing' : exp <= nowSec ? 'expired' : 'pass',
      jwks: 'pending',
    },
  }
}

function isJwksOrNetworkError(err) {
  const code = err?.code || err?.cause?.code
  if (code && JWKS_NETWORK_CODES.has(code)) return true
  if (err?.name === 'TypeError' && /fetch/i.test(err?.message || '')) return true
  if (/Expected 200 OK from the JSON Web Key Set HTTP response/i.test(err?.message || '')) return true
  return false
}

function classifyJwtError(err, diag) {
  const code = err?.code || err?.cause?.code || null
  const reason = sanitizeErrorMessage(err?.reason || err?.message)

  if (isJwksOrNetworkError(err)) {
    return new AuthError({
      status: 503,
      code: 'auth_service_unavailable',
      message: 'Microsoft authentication service is temporarily unreachable. Try again shortly.',
      diagnostic: {
        ...diag,
        errorName: err?.name || 'Error',
        errorCode: code || 'ERR_JWKS_NETWORK',
        claim: 'jwks',
        reason: reason || 'jwks_retrieval_failed',
        checks: { ...diag.checks, jwks: 'failed' },
      },
    })
  }

  if (code === 'ERR_JWT_EXPIRED') {
    return new AuthError({
      status: 401,
      code: 'token_expired',
      message: 'Your Microsoft session has expired. Sign in again to continue.',
      diagnostic: {
        ...diag,
        errorName: err.name,
        errorCode: code,
        claim: err.claim || 'exp',
        reason: reason || 'token_expired',
        checks: { ...diag.checks, jwks: 'pass', expiration: 'expired' },
      },
    })
  }

  if (code === 'ERR_JWT_CLAIM_VALIDATION_FAILED') {
    const claim = err.claim || null
    let mappedCode = 'token_invalid'
    if (claim === 'nbf') mappedCode = 'token_not_before'
    else if (claim === 'aud') mappedCode = 'invalid_audience'
    else if (claim === 'iss') mappedCode = diag.ver === '1.0' ? 'token_version_unsupported' : 'invalid_issuer'

    return new AuthError({
      status: 401,
      code: mappedCode,
      message: 'Your Microsoft sign-in could not be verified. Sign in again.',
      diagnostic: {
        ...diag,
        errorName: err.name,
        errorCode: code,
        claim,
        reason: reason || `claim_validation_failed:${claim}`,
        checks: { ...diag.checks, jwks: 'pass' },
      },
    })
  }

  return new AuthError({
    status: 401,
    code: 'token_invalid',
    message: 'Your sign-in has expired or is not valid. Sign in again.',
    diagnostic: {
      ...diag,
      errorName: err?.name || 'Error',
      errorCode: code || 'ERR_TOKEN_INVALID',
      claim: err?.claim || null,
      reason: reason || 'verification_failed',
      checks: {
        ...diag.checks,
        jwks: code === 'ERR_JWKS_NO_MATCHING_KEY' ? 'no_matching_key' : diag.checks.jwks,
      },
    },
  })
}

// Verifies a Microsoft Entra v2 access token issued for the SyncAI API.
// Multitenant + personal accounts: the issuer depends on the account's tenant, so it is checked against the token's own tid.
export function createTokenVerifier({ clientId, allowedTenants = [], jwks = JWKS } = {}) {
  const normalizedAllowed = allowedTenants.map((t) => String(t).trim().toLowerCase()).filter(Boolean)

  return async function verifyToken(token) {
    const diag = inspectTokenDiagnostics(token, { clientId, allowedTenants: normalizedAllowed })

    if (!diag.isCompactJwt) {
      throw new AuthError({
        status: 401,
        code: 'token_invalid',
        message: 'Your sign-in has expired or is not valid. Sign in again.',
        diagnostic: {
          ...diag,
          errorName: 'JWTInvalid',
          errorCode: 'ERR_JWS_INVALID',
          claim: null,
          reason: diag.segmentCount === 5 ? 'encrypted_jwe_token_unsupported' : 'malformed_or_opaque_token',
        },
      })
    }

    if (!diag.tid) {
      throw new AuthError({
        status: 401,
        code: 'token_invalid',
        message: 'Your sign-in has expired or is not valid. Sign in again.',
        diagnostic: {
          ...diag,
          errorName: 'MissingClaimError',
          errorCode: 'ERR_MISSING_TID',
          claim: 'tid',
          reason: 'Token has no tenant',
        },
      })
    }

    if (normalizedAllowed.length && !normalizedAllowed.includes(diag.tid.toLowerCase())) {
      throw new AuthError({
        status: 403,
        code: 'tenant_not_allowed',
        message: 'Your Microsoft account or organisation is not authorised for SyncAI.',
        diagnostic: {
          ...diag,
          errorName: 'TenantNotAllowedError',
          errorCode: 'ERR_TENANT_NOT_ALLOWED',
          claim: 'tid',
          reason: 'Tenant not allowed',
        },
      })
    }

    let payload
    try {
      ;({ payload } = await jwtVerify(token, jwks, {
        issuer: `https://login.microsoftonline.com/${diag.tid}/v2.0`,
        audience: [clientId, `api://${clientId}`],
        algorithms: ['RS256'],
      }))
    } catch (err) {
      throw classifyJwtError(err, diag)
    }

    try {
      return claimsToIdentity(payload)
    } catch (err) {
      throw new AuthError({
        status: 401,
        code: 'token_invalid',
        message: 'Your sign-in has expired or is not valid. Sign in again.',
        diagnostic: {
          ...diag,
          checks: { ...diag.checks, jwks: 'pass' },
          errorName: err.name || 'Error',
          errorCode: 'ERR_MISSING_IDENTITY_CLAIMS',
          claim: 'oid',
          reason: sanitizeErrorMessage(err.message) || 'Token is missing tid or oid',
        },
      })
    }
  }
}

export function claimsToIdentity(claims) {
  if (!claims.tid || !claims.oid) throw new Error('Token is missing tid or oid')
  return {
    tenantId: claims.tid,
    objectId: claims.oid,
    email: (claims.preferred_username || claims.email || '').toLowerCase() || null,
    displayName: claims.name || null,
  }
}
