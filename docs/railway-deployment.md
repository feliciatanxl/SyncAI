# SyncAI Railway Full-Stack Production Deployment Guide

This guide covers deploying the complete SyncAI web application (`syncai-frontend` + `syncai-api`) on Railway alongside the existing `Postgres` database (migrations V1–V14 already applied) and standalone `syncai-webhook` WhatsApp receiver.

> **Important Safety Guarantees**
> - **Do not** run migrations or alter records on the production `Postgres` database during service onboarding (`server/src/index.js` runs a read-only `verifySchema` check on remote databases).
> - **Do not** modify or redeploy `syncai-webhook` or change Meta webhook configuration.
> - **Do not** place server credentials (`DATABASE_URL`, `GROQ_API_KEY`, `ENTRA_PLANNING_CLIENT_SECRET`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `EMAIL_INTAKE_SECRET`) in `syncai-frontend` variables.

---

## 1. Production Architecture & Proxy Chain

```text
User Browser
  │
  ├──(OIDC PKCE / MSAL + read-only Graph GET)──▶ Microsoft Entra ID & Microsoft Graph
  │
  └──(HTTPS)──▶ Railway Edge Proxy (TLS termination)
                  │
                  └──▶ syncai-frontend (Caddy 2 in client/Dockerfile)
                         ├── Static SPA (/srv) + SPA fallback (/login, /app, /status/*)
                         ├── /healthz ──▶ 200 ok
                         └── /api/* ──(Railway private network, flush_interval -1)──▶ syncai-api (Express 5)
                                                                                        ├── Entra JWT verification (jose + JWKS)
                                                                                        ├── Groq AI (streamed & JSON)
                                                                                        ├── Outlook OBO (Calendars.Read)
                                                                                        ├── Meta Cloud API outbound send
                                                                                        └── PostgreSQL (private DATABASE_URL + LISTEN syncai_wa_sync)

Meta WhatsApp Cloud API ──(HTTPS POST)──▶ Railway Edge ──▶ syncai-webhook (untouched) ──▶ PostgreSQL (NOTIFY syncai_wa_sync)
```

Because `/api/*` passes through **two** reverse proxies before reaching Express (`Railway Edge` → `syncai-frontend` Caddy → `syncai-api`), `syncai-api` sets `TRUST_PROXY=2` while Caddy sets `trusted_proxies static private_ranges 100.64.0.0/10 fc00::/7` plus **`trusted_proxies_strict`** (enforcing right-to-left `X-Forwarded-For` parsing inside Caddy matching Express's `proxy-addr` hop resolution). Spoofed leftmost `X-Forwarded-For`, `X-Real-IP`, and RFC 7239 `Forwarded` headers are rejected/ignored by the 2-hop right-to-left chain so `express-rate-limit` isolates each browser client's real IP.

---

## 2. Railway Service Configuration

Project: **SyncAI** · Environment: **production**

### Service 1: `syncai-api` (Express 5 Private API)

| Setting | Recommended Value |
| --- | --- |
| **Root Directory** | `/server` |
| **Config File Path (optional)** | `/server/railway.api.toml` *(named `railway.api.toml` so it never affects `syncai-webhook`)* |
| **Builder** | `RAILPACK` (Node.js `>=22`, installs locked dependencies via `server/package-lock.json`) |
| **Build Command** | Default (`npm ci` via Railpack) |
| **Start Command** | `npm start` (`node --env-file-if-exists=.env src/index.js`) |
| **Healthcheck Path** | `/api/health` |
| **Healthcheck Timeout** | `100` |
| **Restart Policy** | `ON_FAILURE` (max retries `5`) |
| **Public Networking** | **Disabled** (private networking only — exposed internally at `syncai-api.railway.internal:3000`) |

#### `syncai-api` Environment Variables

Configure in Railway (`syncai-api` → Variables). Use Railway reference variables for shared internal links and webhook secrets:

| Variable | Value / Railway Reference | Notes |
| --- | --- | --- |
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` | Private Railway PostgreSQL URL. Triggers read-only `verifySchema(pool)` with cold-wake retry backoff (`DEFAULT_DB_RETRY`); never migrates or modifies schema. |
| `PORT` | `3000` | Must match the port referenced by `syncai-frontend` (`API_UPSTREAM`). |
| `TRUST_PROXY` | `2` | 2 hops: Railway Edge + `syncai-frontend` Caddy reverse proxy. |
| `ENTRA_CLIENT_ID` | `<Entra Application (client) ID>` | Must match `VITE_ENTRA_CLIENT_ID` on `syncai-frontend`. |
| `ALLOWED_TENANT_IDS` | `<comma-separated Entra tenant ID(s)>` | Recommended for production access governance. **Required** if `ADMIN_EMAILS` is used (otherwise `ADMIN_EMAILS` is ignored). Leave empty only if multi-tenant/personal Microsoft accounts are intentionally permitted (accounts stay `pending` until approved by an existing admin). |
| `ADMIN_EMAILS` | `<bootstrap admin email(s)>` | Used only when `users` has zero `admin` rows and `ALLOWED_TENANT_IDS` is set. |
| `ENTRA_PLANNING_CLIENT_SECRET` | `<Entra client secret>` *(optional)* | Server-only confidential credential for My Plan Outlook OBO (`Calendars.Read`). Note: not set in local `server/.env`; if omitted, My Plan reports Outlook availability as unknown and blocks server schedule generation/acceptance as designed. |
| `GROQ_API_KEY` | `<Groq API key>` | Server-side key for Ask SyncAI, Case Briefs, WhatsApp reply drafting/summary/translation, and planning AI review. |
| `ACTIVITY_RETENTION_DAYS` | `365` | Audit retention window (used by explicit `scripts/purge-activity.js` maintenance). |
| `WHATSAPP_ENABLED` | `true` *(or `false`)* | Controls outbound WhatsApp sending from `syncai-api`. |
| `WHATSAPP_API_VERSION` | `${{syncai-webhook.WHATSAPP_API_VERSION}}` | Match `syncai-webhook` (e.g. `v21.0`). |
| `WHATSAPP_ACCESS_TOKEN` | `<Meta WhatsApp Cloud API permanent/system token>` | Server-side only; never placed on `syncai-webhook` or `syncai-frontend`. |
| `WHATSAPP_PHONE_NUMBER_ID` | `${{syncai-webhook.WHATSAPP_PHONE_NUMBER_ID}}` | Meta Phone Number ID. |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | `${{syncai-webhook.WHATSAPP_BUSINESS_ACCOUNT_ID}}` | Meta WABA ID. |
| `WHATSAPP_DISPLAY_PHONE_NUMBER` | `<optional company E.164 display number>` | Non-secret display fallback for Settings UI. |
| `WHATSAPP_VERIFY_TOKEN` | `${{syncai-webhook.WHATSAPP_VERIFY_TOKEN}}` | Shared verification token so `syncai-api` reports `webhookConfigured: true` in Admin Settings. |
| `WHATSAPP_APP_SECRET` | `${{syncai-webhook.WHATSAPP_APP_SECRET}}` | Meta App Secret. |
| `WHATSAPP_TEST_RECIPIENT_ALLOWLIST` | `<optional comma-separated E.164 numbers>` | Restricts outbound sends during pilot/UAT; leave empty to allow any active consented case contact. |
| `WHATSAPP_WEBHOOK_PUBLIC_URL` | `https://${{syncai-webhook.RAILWAY_PUBLIC_DOMAIN}}/api/webhooks/whatsapp` | Points Admin Settings status check to the live standalone webhook URL (`https://syncai-webhook-production.up.railway.app/api/webhooks/whatsapp`). |
| `WHATSAPP_RETENTION_DAYS` | `${{syncai-webhook.WHATSAPP_RETENTION_DAYS}}` | Defaults to `180`. |
| `EMAIL_INTAKE_SECRET` / `EMAIL_INTAKE_MAILBOXES` / `EMAIL_INTAKE_TRIAGE_MANAGER_IDS` | *(optional — omit unless Power Automate intake is enabled)* | Leave unset when intake is disabled. |

---

### Service 2: `syncai-frontend` (React + Vite Static Build + Caddy 2 Reverse Proxy)

| Setting | Recommended Value |
| --- | --- |
| **Root Directory** | `/client` |
| **Config File Path** | `/client/railway.toml` *(auto-detected from `/client`)* |
| **Builder** | `DOCKERFILE` (`client/Dockerfile`) |
| **Dockerfile Path** | `Dockerfile` *(relative to `/client`)* |
| **Build Command** | Defined in `client/Dockerfile` (`npm ci` + `npm run build` on `node:22-alpine`) |
| **Start Command** | Defined in `client/Dockerfile` (`caddy run --config /etc/caddy/Caddyfile --adapter caddyfile`) |
| **Healthcheck Path** | `/healthz` *(returns `200 ok`; `/` also returns `200`)* |
| **Healthcheck Timeout** | `100` |
| **Restart Policy** | `ON_FAILURE` (max retries `5`) |
| **Public Networking** | **Enabled** — Generate Railway HTTPS domain (e.g. `https://syncai-frontend-production.up.railway.app`) or attach custom HTTPS domain; target port `8080` (Caddy listens on `:{$PORT:8080}`). |

#### `syncai-frontend` Environment Variables (Public Build + Caddy Runtime Only)

Only public `VITE_*` variables and Caddy proxy runtime configuration belong here. **Never add server credentials.**

| Variable | Value / Railway Reference | Notes |
| --- | --- | --- |
| `VITE_ENTRA_CLIENT_ID` | `${{syncai-api.ENTRA_CLIENT_ID}}` | Public Entra Application (client) ID baked into Vite bundle. |
| `VITE_ENTRA_TENANT_ID` | `common` *(or your Entra tenant GUID)* | Matches your Entra registration audience (`common` for multi-tenant + personal, or single tenant GUID). |
| `VITE_ENTRA_REDIRECT_URI` | `https://${{RAILWAY_PUBLIC_DOMAIN}}/login` | Production Entra SPA redirect URI. *(Optional: if omitted, `msal.js` defaults to `${window.location.origin}/login`, avoiding rebuilds if the domain changes.)* |
| `VITE_API_BASE_URL` | `/api` | Must stay `/api` so browser requests go same-origin to Caddy and proxy privately to `syncai-api`. |
| `VITE_API_SCOPE` | *(optional — leave unset or set `api://<client ID>/access_as_user`)* | `msal.js` defaults to `api://${VITE_ENTRA_CLIENT_ID}/access_as_user`. |
| `VITE_CASE_DATA` | *(leave unset)* | Empty defaults to `api` (PostgreSQL via `syncai-api`). Never set `demo` in production. |
| `API_UPSTREAM` | `http://${{syncai-api.RAILWAY_PRIVATE_DOMAIN}}:${{syncai-api.PORT}}` | Resolves to `http://syncai-api.railway.internal:3000` over Railway private networking (also Caddy's default if unset). |

> **Important Vite Build Note:** `VITE_*` variables are baked into the JavaScript bundle at Docker build time. Whenever you add or change any `VITE_*` variable (including `RAILWAY_PUBLIC_DOMAIN` if `VITE_ENTRA_REDIRECT_URI` references it), trigger a redeploy of `syncai-frontend` so the image rebuilds with the updated values.

---

### Existing Services (Do Not Modify)

- **`Postgres`**: Existing shared PostgreSQL 18 (`postgres-volume`, migrations V1–V14 applied). Note `sleepApplication` is enabled; `syncai-api` includes bounded startup retry backoff (`DEFAULT_DB_RETRY`) to wake it cleanly.
- **`syncai-webhook`**: Existing standalone WhatsApp receiver (`https://syncai-webhook-production.up.railway.app`, Root Directory `/server` or CLI upload with `server/.railwayignore`, `npm run start:webhook`, `/health`). Leave untouched.

---

## 3. Private Networking & Public HTTPS Setup

1. **Private Networking (`syncai-frontend` → `syncai-api` → `Postgres`)**:
   - Ensure `syncai-api` has **no** public domain in Railway Settings → Networking.
   - Ensure `syncai-api` listens on dual-stack `::` (which Node's `app.listen(port)` does by default when no IPv4-only host is passed), accepting IPv6 connections on `syncai-api.railway.internal:3000`.
   - `syncai-frontend` Caddy proxies `/api` and `/api/*` directly to `${API_UPSTREAM}` with `flush_interval -1` and compression disabled on `/api/*`, preserving paths, `Authorization: Bearer` headers, multipart evidence uploads, binary downloads, `GET /api/whatsapp/stream` SSE frames, and `POST /api/assistant` text streaming.
2. **Public HTTPS Frontend Domain**:
   - In `syncai-frontend` → Settings → Networking → **Public Networking**, click **Generate Domain** (or attach your custom domain with Railway TLS).
   - If using a custom domain, verify DNS CNAME propagation and wait for Railway's TLS certificate to reach **Active**.

---

## 4. Microsoft Entra SPA Production Configuration

In **Azure Portal → Microsoft Entra ID → App registrations → SyncAI → Authentication**:

1. Under **Single-page application (SPA)** (not Web), add the exact production redirect URI:
   - `https://<your-syncai-frontend-domain>/login`
   - Keep `http://localhost:5173/login` for local development.
2. Confirm **Front-channel logout URL** / post-logout redirect URI (if configured):
   - `https://<your-syncai-frontend-domain>/`
3. Under **Expose an API**, verify scope `api://<ENTRA_CLIENT_ID>/access_as_user` is enabled and authorised for the client app.
4. Under **API permissions**, verify delegated Microsoft Graph permissions:
   - `User.Read`
   - `Calendars.Read` (also required for server-side OBO if `ENTRA_PLANNING_CLIENT_SECRET` is configured)
   - `Tasks.Read`
5. Ensure **Access tokens** / **ID tokens** version in App Manifest is `requestedAccessTokenVersion: 2` (matches `auth.js` v2.0 issuer validation).

---

## 5. GitHub Integration, `.railwayignore`, and CI/CD

### `.railwayignore` Safety

- Root [`.railwayignore`](../.railwayignore) no longer excludes `client/`, so full-repo Railway CLI commands never drop the frontend, while still excluding `.env*`, `node_modules/`, `dist/`, `build/`, local DB dumps, `prototype/`, `docs/`, and tests.
- [`client/.dockerignore`](../client/.dockerignore) excludes `.env*`, `node_modules/`, `dist/`, and local caches from the `syncai-frontend` Docker build context.
- [`server/.railwayignore`](../server/.railwayignore) and [`server/railway.webhook.toml`](../server/railway.webhook.toml) remain intact for `syncai-webhook`.

### CI/CD & Railway GitHub Auto-Deploy

- **GitHub Actions ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml))**:
  - `test` job: runs prototype rule tests (`faketime`) and `server` unit + PostgreSQL 16 & 18 integration tests (`SKIP=0` enforced).
  - `client` job: runs `npm ci`, `npm run lint`, `npm test`, `npm run build`, builds `syncai-frontend:ci` (`docker build --build-arg VITE_API_BASE_URL=/api -t syncai-frontend:ci .` including `caddy validate`), and starts an ephemeral `caddy-ci` container to verify SPA fallbacks (`/`, `/login`, `/app`, `/status/404`), `/healthz`, asset caching, missing-asset `404`, CSP/COOP/security headers, `/api` path/Bearer forwarding, right-to-left `X-Forwarded-For`, and unbuffered SSE + streamed AI responses.
  - **PR #42 pre-deploy verification (`060d884`):** GitHub Actions CI run `53153470085` (`Server API & DB (16-alpine)` & `(18-alpine)`: 331 server + 187 prototype tests each with 0 skipped; `Client Lint, Test & Build`: 334 unit tests, Docker build, and live Caddy runtime check) and CodeQL run `53153468311` (0 alerts) all passed prior to merge. Live Railway deployment of `syncai-api` and `syncai-frontend` remains **pending PR approval and Railway service provisioning**.
- **Railway GitHub Integration**:
  - Connect `feliciatanxl/SyncAI` (`main` branch) to `syncai-api` (Root Directory `/server`, Config File `/server/railway.api.toml`) and `syncai-frontend` (Root Directory `/client`, Config File `/client/railway.toml`).
  - Enable **Wait for CI** on both services so Railway only deploys after `.github/workflows/ci.yml` passes on `main`.
  - Keep `syncai-webhook` disconnected from auto-deploys if it is managed manually via CLI, or avoid touching its configuration.

---

## 6. Post-Deploy Smoke Checklist

After merging the approved PR and configuring variables in Railway:

1. Check `syncai-api` logs: confirm `Database: remote (postgres.railway.internal), schema verified read-only, not migrated` and `SyncAI API listening on port 3000 (/api)`.
2. Check `syncai-frontend` health: `GET https://<frontend-domain>/healthz` returns `200 ok`.
3. Check SPA direct navigation & refresh on `https://<frontend-domain>/`, `/login`, and `/app` (all serve `index.html` with `200`, security headers, and `Cache-Control: no-cache, must-revalidate`).
4. Check proxied health endpoint: `GET https://<frontend-domain>/api/health` returns `200 {"ok":true,"db":"up"}` (and `GET https://<frontend-domain>/api/me` without token returns `401`).
5. Sign in via Microsoft Entra ID on `/login`, verify redirect to `/app`, check `/api/whatsapp/stream` SSE connection stays `connected` in DevTools Network tab, test Ask SyncAI streaming, Case Action Centre CRUD + evidence upload/download, My Plan across Admin/Manager/Member roles, and verify `https://syncai-webhook-production.up.railway.app/health` remains healthy.

---

## 7. Rollback Plan

Because this deployment uses additive configuration only (zero database schema mutations, zero changes to `syncai-webhook` or Meta webhook settings):

1. **Instant Deployment Rollback (Zero DB Impact)**:
   - In Railway Dashboard → `syncai-frontend` (or `syncai-api`) → **Deployments** → select the last known healthy deployment → **Rollback**.
   - Or revert the merge commit on `main` (`git revert -m 1 <merge-sha>`) and let CI + Railway redeploy.
2. **Isolate Frontend Traffic Without Disrupting Webhook**:
   - Removing or pausing the public domain on `syncai-frontend` immediately blocks browser traffic while `syncai-webhook` continues ingesting Meta WhatsApp webhooks into `Postgres` without message loss.
3. **Entra Auth Rollback**:
   - Remove the production `https://<frontend-domain>/login` redirect URI from the Microsoft Entra SPA registration to halt production sign-ins while leaving `http://localhost:5173/login` intact.
4. **Database Safety**:
   - `syncai-api` never runs migrations on remote `Postgres`. No database rollback (`DROP`/`DELETE`) is required or permitted.
