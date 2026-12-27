// Shared WhatsApp Business Cloud API HTTP webhook handlers (used by both local Express API and the standalone Railway webhook receiver).

export const WHATSAPP_WEBHOOK_PATH = '/api/webhooks/whatsapp'

export function captureWhatsAppRawBody(req, _res, buf) {
  if ((req.originalUrl || '').startsWith(WHATSAPP_WEBHOOK_PATH)) {
    req.rawBody = buf
  }
}

export function mountWhatsAppWebhookRoutes(router, { whatsapp, processWebhook, fail }) {
  router.get('/webhooks/whatsapp', (req, res) => {
    if (!whatsapp) return fail(res, 503, 'WhatsApp webhook service is not configured.')
    const check = whatsapp.verifyWebhookChallenge(req.query)
    if (!check.ok) return fail(res, check.status, check.message || 'Webhook verification failed.')
    return res.status(200).type('text/plain').send(check.challenge)
  })

  router.post('/webhooks/whatsapp', async (req, res) => {
    if (!whatsapp || !processWebhook) return fail(res, 503, 'WhatsApp webhook service is not configured.')
    if (!whatsapp.getPublicStatus?.().webhookConfigured) {
      return fail(res, 503, 'WhatsApp webhook signing secret or verify token is not configured.')
    }
    if (!whatsapp.verifyWebhookSignature(req.rawBody, req.get('x-hub-signature-256'))) {
      return fail(res, 403, 'Invalid webhook signature.')
    }
    const parsed = whatsapp.parseWebhookPayload(req.body)
    const summary = await processWebhook(parsed)
    return res.status(200).json({ received: true, ...summary })
  })
}
