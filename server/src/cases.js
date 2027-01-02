// Case Action Centre store. Every read and write is scoped in SQL to the signed-in person's persisted team
// places, never to ids sent by the browser: managers see cases of the teams they lead, team members the cases
// assigned to them in their own team. Admins and pending/disabled accounts are stopped before reaching here
// (see app.js) and also have no scope below. Out-of-scope cases answer 404, so their existence isn't revealed.
// Each change and its audit row are written in one transaction. Nothing here calls Groq directly.
import { RuleError } from './teams.js'
import { DEFAULT_DB_RETRY, runTransactionBeforeBeginRetry } from './dbRetry.js'
import {
  STAGES, WORKFLOW_STAGES, URGENCIES, activeBlockers, activeCheckpoints, activeEvidence,
  caseStage, checkArchive, checkCancel, checkReinstate, checkTransition, closureGaps, wouldCreateCheckpointCycle,
} from './caseRules.js'
import { validateEvidenceFile } from './evidenceFiles.js'
import { effortBalance, progressColumns, progressJoins } from './dutyProgress.js'
import { redact } from './guardrails.js'
import { createCaseCommsStore } from './caseComms.js'
import { normalizeOrgDisplayPhone, sanitizeMetaDetail } from './whatsapp.js'

export const CASE_SCHEMA = `
-- Operational cases. Resident contact details live in case_contacts, not here.
CREATE TABLE IF NOT EXISTS cases (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  number      TEXT NOT NULL UNIQUE CHECK (length(number) BETWEEN 1 AND 40),
  team_id     UUID NOT NULL REFERENCES teams (id) ON DELETE RESTRICT,
  owner_id    UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  title       TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  category    TEXT NOT NULL DEFAULT '',
  estate      TEXT NOT NULL DEFAULT '',
  block       TEXT NOT NULL DEFAULT '',
  location    TEXT NOT NULL DEFAULT '',
  urgency     TEXT NOT NULL CHECK (urgency IN ('critical', 'high', 'medium', 'low')),
  stage       TEXT NOT NULL DEFAULT 'open' CHECK (stage IN ('open', 'in_progress', 'pending_external', 'ready_for_closure', 'closed')),
  description TEXT NOT NULL DEFAULT '',
  deadline    TIMESTAMPTZ,
  fictional   BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cases_team ON cases (team_id);
CREATE INDEX IF NOT EXISTS cases_owner ON cases (owner_id);

-- Kept apart from case metadata so it can be restricted, masked or purged on its own.
CREATE TABLE IF NOT EXISTS case_contacts (
  case_id UUID PRIMARY KEY REFERENCES cases (id) ON DELETE CASCADE,
  name    TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120)
);

CREATE TABLE IF NOT EXISTS case_blockers (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id           UUID NOT NULL REFERENCES cases (id) ON DELETE CASCADE,
  title             TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  responsible_party TEXT NOT NULL DEFAULT '',
  party_type        TEXT NOT NULL DEFAULT 'internal' CHECK (party_type IN ('resident', 'contractor', 'agency', 'internal')),
  due               TIMESTAMPTZ,
  resolved          BOOLEAN NOT NULL DEFAULT false,
  recorded_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at       TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS case_blockers_case ON case_blockers (case_id);

CREATE TABLE IF NOT EXISTS case_checkpoints (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id              UUID NOT NULL REFERENCES cases (id) ON DELETE CASCADE,
  kind                 TEXT NOT NULL CHECK (kind IN ('inspection', 'resident', 'contractor', 'appointment', 'other')),
  title                TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  due                  TIMESTAMPTZ,
  completed            BOOLEAN NOT NULL DEFAULT false,
  completed_at         TIMESTAMPTZ,
  required_for_closure BOOLEAN NOT NULL DEFAULT true,
  requires_manager     BOOLEAN NOT NULL DEFAULT false,
  position             INT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS case_checkpoints_case ON case_checkpoints (case_id);

CREATE TABLE IF NOT EXISTS case_evidence (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id              UUID NOT NULL REFERENCES cases (id) ON DELETE CASCADE,
  title                TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  file_name            TEXT,
  type                 TEXT NOT NULL DEFAULT 'Document',
  size                 TEXT,
  status               TEXT NOT NULL DEFAULT 'missing' CHECK (status IN ('missing', 'pending_review', 'verified')),
  required_for_closure BOOLEAN NOT NULL DEFAULT true,
  uploaded_at          TIMESTAMPTZ,
  uploaded_by          TEXT,
  verified_by          TEXT
);
CREATE INDEX IF NOT EXISTS case_evidence_case ON case_evidence (case_id);

-- Timeline entries (progress notes) and logged communications. Nothing is sent to anyone from here.
CREATE TABLE IF NOT EXISTS case_events (
  id          BIGSERIAL PRIMARY KEY,
  case_id     UUID NOT NULL REFERENCES cases (id) ON DELETE CASCADE,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  kind        TEXT NOT NULL CHECK (kind IN ('timeline', 'communication')),
  type        TEXT NOT NULL DEFAULT 'update',
  title       TEXT NOT NULL DEFAULT '',
  summary     TEXT NOT NULL CHECK (length(summary) BETWEEN 1 AND 2000),
  source      TEXT NOT NULL DEFAULT '',
  channel     TEXT,
  direction   TEXT CHECK (direction IN ('inbound', 'outbound')),
  party       TEXT,
  actor_id    UUID REFERENCES users (id) ON DELETE SET NULL,
  actor_label TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS case_events_case ON case_events (case_id, at);

-- Append-only audit of every case change. No route edits or deletes it, and a case with history can't be
-- deleted (RESTRICT). Note and message text stays in case_events; this only points at the event.
CREATE TABLE IF NOT EXISTS case_history (
  id           BIGSERIAL PRIMARY KEY,
  case_id      UUID NOT NULL REFERENCES cases (id) ON DELETE RESTRICT,
  at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_id     UUID REFERENCES users (id) ON DELETE SET NULL,
  actor_label  TEXT NOT NULL DEFAULT '',
  action       TEXT NOT NULL,
  field        TEXT,
  before_value TEXT,
  after_value  TEXT,
  reason       TEXT
);
CREATE INDEX IF NOT EXISTS case_history_case ON case_history (case_id, id);
`

export const CASE_SCHEMA_V2 = `
ALTER TABLE cases ADD COLUMN IF NOT EXISTS follow_up_due TIMESTAMPTZ;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS version INT NOT NULL DEFAULT 1;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS client_request_id UUID;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS archived_by UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS archive_reason TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS cases_request_id_once ON cases (created_by, client_request_id) WHERE client_request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS cases_archived ON cases (archived_at);

ALTER TABLE case_blockers ADD COLUMN IF NOT EXISTS suggested_action TEXT NOT NULL DEFAULT '';
ALTER TABLE case_blockers ADD COLUMN IF NOT EXISTS resolution_note TEXT NOT NULL DEFAULT '';
ALTER TABLE case_blockers ADD COLUMN IF NOT EXISTS recorded_by UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE case_blockers ADD COLUMN IF NOT EXISTS resolved_by UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE case_blockers ADD COLUMN IF NOT EXISTS withdrawn_at TIMESTAMPTZ;
ALTER TABLE case_blockers ADD COLUMN IF NOT EXISTS withdrawn_by UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE case_blockers ADD COLUMN IF NOT EXISTS withdraw_reason TEXT;

ALTER TABLE case_checkpoints ADD COLUMN IF NOT EXISTS depends_on_id UUID REFERENCES case_checkpoints (id) ON DELETE SET NULL;
ALTER TABLE case_checkpoints ADD COLUMN IF NOT EXISTS completion_notes TEXT NOT NULL DEFAULT '';
ALTER TABLE case_checkpoints ADD COLUMN IF NOT EXISTS completed_by UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE case_checkpoints ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE case_checkpoints ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE case_checkpoints ADD COLUMN IF NOT EXISTS withdrawn_at TIMESTAMPTZ;
ALTER TABLE case_checkpoints ADD COLUMN IF NOT EXISTS withdrawn_by UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE case_checkpoints ADD COLUMN IF NOT EXISTS withdraw_reason TEXT;
ALTER TABLE case_checkpoints DROP CONSTRAINT IF EXISTS case_checkpoints_no_self_dep;
ALTER TABLE case_checkpoints ADD CONSTRAINT case_checkpoints_no_self_dep CHECK (depends_on_id IS NULL OR depends_on_id <> id);

ALTER TABLE case_evidence ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';
ALTER TABLE case_evidence ADD COLUMN IF NOT EXISTS mime_type TEXT;
ALTER TABLE case_evidence ADD COLUMN IF NOT EXISTS size_bytes INT;
ALTER TABLE case_evidence ADD COLUMN IF NOT EXISTS uploaded_by_id UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE case_evidence ADD COLUMN IF NOT EXISTS verified_by_id UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE case_evidence ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
ALTER TABLE case_evidence ADD COLUMN IF NOT EXISTS rejected_by TEXT;
ALTER TABLE case_evidence ADD COLUMN IF NOT EXISTS rejected_by_id UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE case_evidence ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ;
ALTER TABLE case_evidence ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
ALTER TABLE case_evidence ADD COLUMN IF NOT EXISTS withdrawn_at TIMESTAMPTZ;
ALTER TABLE case_evidence ADD COLUMN IF NOT EXISTS withdrawn_by UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE case_evidence ADD COLUMN IF NOT EXISTS withdraw_reason TEXT;
ALTER TABLE case_evidence DROP CONSTRAINT IF EXISTS case_evidence_status_check;
ALTER TABLE case_evidence ADD CONSTRAINT case_evidence_status_check CHECK (status IN ('missing', 'pending_review', 'verified', 'rejected'));

CREATE TABLE IF NOT EXISTS case_evidence_files (
  evidence_id  UUID PRIMARY KEY REFERENCES case_evidence (id) ON DELETE CASCADE,
  content_type TEXT NOT NULL,
  size_bytes   INT NOT NULL CHECK (size_bytes BETWEEN 1 AND 5242880),
  sha256       TEXT NOT NULL,
  data         BYTEA NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE case_events ADD COLUMN IF NOT EXISTS outcome TEXT;
ALTER TABLE case_events ADD COLUMN IF NOT EXISTS follow_up_commitment TEXT;
ALTER TABLE case_events ADD COLUMN IF NOT EXISTS follow_up_due TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS user_notification_reads (
  user_id          UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  notification_key TEXT NOT NULL CHECK (length(notification_key) BETWEEN 1 AND 200),
  read_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, notification_key)
);
`

export const CASE_SCHEMA_V4 = `
ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS id UUID NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS contact_type TEXT NOT NULL DEFAULT 'resident';
ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS phone_e164 TEXT;
ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS whatsapp_eligible BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS consent_status TEXT NOT NULL DEFAULT 'unknown';
ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS consent_recorded_at TIMESTAMPTZ;
ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS consent_recorded_by UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS consent_note TEXT NOT NULL DEFAULT '';
ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS opted_out_at TIMESTAMPTZ;
ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS opt_out_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

DO $$
DECLARE pk_name TEXT;
BEGIN
  SELECT c.conname INTO pk_name
  FROM pg_constraint c
  JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
  WHERE c.conrelid = 'case_contacts'::regclass AND c.contype = 'p' AND a.attname = 'case_id';
  IF pk_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE case_contacts DROP CONSTRAINT %I', pk_name);
    ALTER TABLE case_contacts ADD PRIMARY KEY (id);
  END IF;
END $$;

ALTER TABLE case_contacts DROP CONSTRAINT IF EXISTS case_contacts_type_check;
ALTER TABLE case_contacts ADD CONSTRAINT case_contacts_type_check CHECK (contact_type IN ('resident', 'contractor', 'operational'));
ALTER TABLE case_contacts DROP CONSTRAINT IF EXISTS case_contacts_consent_check;
ALTER TABLE case_contacts ADD CONSTRAINT case_contacts_consent_check CHECK (consent_status IN ('unknown', 'granted', 'declined', 'opted_out'));
ALTER TABLE case_contacts DROP CONSTRAINT IF EXISTS case_contacts_phone_check;
ALTER TABLE case_contacts ADD CONSTRAINT case_contacts_phone_check CHECK (phone_e164 IS NULL OR phone_e164 ~ '^\\+[1-9][0-9]{7,14}$');
CREATE INDEX IF NOT EXISTS case_contacts_case ON case_contacts (case_id);
CREATE UNIQUE INDEX IF NOT EXISTS case_contacts_case_phone ON case_contacts (case_id, phone_e164) WHERE phone_e164 IS NOT NULL;
CREATE INDEX IF NOT EXISTS case_contacts_phone ON case_contacts (phone_e164) WHERE phone_e164 IS NOT NULL;

ALTER TABLE case_events ADD COLUMN IF NOT EXISTS contact_id UUID REFERENCES case_contacts (id) ON DELETE SET NULL;
ALTER TABLE case_events ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMPTZ;
ALTER TABLE case_events ADD COLUMN IF NOT EXISTS acknowledged_by UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE case_events ADD COLUMN IF NOT EXISTS acknowledgement_note TEXT;

CREATE TABLE IF NOT EXISTS case_whatsapp_messages (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id              UUID REFERENCES cases (id) ON DELETE CASCADE,
  contact_id           UUID REFERENCES case_contacts (id) ON DELETE SET NULL,
  direction            TEXT NOT NULL CHECK (direction IN ('outbound', 'inbound')),
  message_mode         TEXT NOT NULL DEFAULT 'freeform' CHECK (message_mode IN ('freeform', 'template', 'inbound')),
  template_name        TEXT,
  template_language    TEXT,
  body                 TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 4096),
  status               TEXT NOT NULL CHECK (status IN ('sending', 'accepted', 'sent', 'delivered', 'read', 'failed', 'delivery_unknown', 'received')),
  match_status         TEXT NOT NULL DEFAULT 'matched' CHECK (match_status IN ('matched', 'unmatched', 'dismissed')),
  candidate_case_ids   UUID[] NOT NULL DEFAULT '{}',
  client_request_id    UUID,
  provider_message_id  TEXT,
  sender_user_id       UUID REFERENCES users (id) ON DELETE SET NULL,
  sender_label         TEXT NOT NULL DEFAULT '',
  from_phone_e164      TEXT,
  to_phone_e164        TEXT,
  error_code           TEXT,
  error_message        TEXT,
  sent_at              TIMESTAMPTZ,
  delivered_at         TIMESTAMPTZ,
  read_at              TIMESTAMPTZ,
  failed_at            TIMESTAMPTZ,
  status_updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  staff_read_at        TIMESTAMPTZ,
  staff_read_by        UUID REFERENCES users (id) ON DELETE SET NULL,
  acknowledged_at      TIMESTAMPTZ,
  acknowledged_by      UUID REFERENCES users (id) ON DELETE SET NULL,
  acknowledgement_note TEXT,
  reconciled_at        TIMESTAMPTZ,
  reconciled_by        UUID REFERENCES users (id) ON DELETE SET NULL,
  reconcile_note       TEXT,
  retain_until         TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '180 days'),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS case_wa_request_once ON case_whatsapp_messages (case_id, client_request_id) WHERE case_id IS NOT NULL AND client_request_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS case_wa_provider_msg_once ON case_whatsapp_messages (provider_message_id) WHERE provider_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS case_wa_case_created ON case_whatsapp_messages (case_id, created_at DESC);
CREATE INDEX IF NOT EXISTS case_wa_contact_created ON case_whatsapp_messages (contact_id, direction, created_at DESC);
CREATE INDEX IF NOT EXISTS case_wa_unmatched ON case_whatsapp_messages (match_status, created_at DESC) WHERE match_status = 'unmatched';

CREATE TABLE IF NOT EXISTS whatsapp_webhook_events (
  id                  BIGSERIAL PRIMARY KEY,
  dedup_key           TEXT NOT NULL UNIQUE CHECK (length(dedup_key) BETWEEN 1 AND 240),
  event_type          TEXT NOT NULL CHECK (event_type IN ('message', 'status', 'other')),
  provider_message_id TEXT,
  phone_number_id     TEXT,
  business_account_id TEXT,
  event_timestamp     TIMESTAMPTZ,
  processing_status   TEXT NOT NULL CHECK (processing_status IN ('processed', 'unmatched', 'ignored', 'out_of_order')),
  detail_code         TEXT,
  received_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wa_webhook_received ON whatsapp_webhook_events (received_at DESC);
`

export const CASE_SCHEMA_V7 = `
DO $$
DECLARE chk_name TEXT;
BEGIN
  SELECT c.conname INTO chk_name
  FROM pg_constraint c
  JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
  WHERE c.conrelid = 'cases'::regclass AND c.contype = 'c' AND a.attname = 'stage';
  IF chk_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE cases DROP CONSTRAINT %I', chk_name);
  END IF;
END $$;
ALTER TABLE cases ADD CONSTRAINT cases_stage_check CHECK (stage IN ('open', 'in_progress', 'pending_external', 'ready_for_closure', 'closed', 'cancelled'));
ALTER TABLE cases ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS cancelled_by UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS cancel_reason TEXT;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS pre_cancel_stage TEXT;
CREATE INDEX IF NOT EXISTS cases_cancelled ON cases (cancelled_at);

ALTER TABLE case_checkpoints ADD COLUMN IF NOT EXISTS responsible_party TEXT NOT NULL DEFAULT '';

ALTER TABLE case_evidence ADD COLUMN IF NOT EXISTS current_revision INT NOT NULL DEFAULT 1;
CREATE TABLE IF NOT EXISTS case_evidence_revisions (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  evidence_id         UUID NOT NULL REFERENCES case_evidence (id) ON DELETE CASCADE,
  revision_number     INT NOT NULL CHECK (revision_number >= 1),
  file_name           TEXT NOT NULL,
  size_label          TEXT NOT NULL DEFAULT '',
  content_type        TEXT NOT NULL,
  size_bytes          INT NOT NULL CHECK (size_bytes BETWEEN 1 AND 5242880),
  sha256              TEXT NOT NULL,
  data                BYTEA NOT NULL,
  uploaded_by         TEXT,
  uploaded_by_id      UUID REFERENCES users (id) ON DELETE SET NULL,
  uploaded_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  verification_status TEXT NOT NULL DEFAULT 'pending_review',
  verified_by         TEXT,
  verified_at         TIMESTAMPTZ,
  rejected_by         TEXT,
  rejected_at         TIMESTAMPTZ,
  rejection_reason    TEXT,
  replace_reason      TEXT NOT NULL DEFAULT '',
  UNIQUE (evidence_id, revision_number)
);
CREATE INDEX IF NOT EXISTS case_evidence_revisions_ev ON case_evidence_revisions (evidence_id, revision_number DESC);
INSERT INTO case_evidence_revisions (
  evidence_id, revision_number, file_name, size_label, content_type, size_bytes, sha256, data,
  uploaded_by, uploaded_by_id, uploaded_at, verification_status, verified_by, verified_at,
  rejected_by, rejected_at, rejection_reason, replace_reason
)
SELECT e.id, 1, coalesce(e.file_name, 'evidence'), coalesce(e.size, ''), f.content_type, f.size_bytes, f.sha256, f.data,
       e.uploaded_by, e.uploaded_by_id, coalesce(e.uploaded_at, f.created_at),
       CASE WHEN e.status IN ('verified', 'rejected') THEN e.status ELSE 'pending_review' END,
       e.verified_by, e.verified_at, e.rejected_by, e.rejected_at, e.rejection_reason, ''
FROM case_evidence e
JOIN case_evidence_files f ON f.evidence_id = e.id
ON CONFLICT (evidence_id, revision_number) DO NOTHING;

ALTER TABLE case_contacts DROP CONSTRAINT IF EXISTS case_contacts_type_check;
ALTER TABLE case_contacts ADD CONSTRAINT case_contacts_type_check CHECK (contact_type IN ('resident', 'contractor', 'agency', 'operational'));
ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS role_label TEXT NOT NULL DEFAULT '';
ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '';
ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS preferred_channel TEXT NOT NULL DEFAULT 'whatsapp';
ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS preferred_language TEXT NOT NULL DEFAULT 'en';
ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '';
ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMPTZ;
ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS deactivated_by UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE case_contacts ADD COLUMN IF NOT EXISTS deactivation_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE case_contacts DROP CONSTRAINT IF EXISTS case_contacts_pref_channel_check;
ALTER TABLE case_contacts ADD CONSTRAINT case_contacts_pref_channel_check CHECK (preferred_channel IN ('whatsapp', 'phone', 'email', 'in_person'));
ALTER TABLE case_contacts DROP CONSTRAINT IF EXISTS case_contacts_pref_lang_check;
ALTER TABLE case_contacts ADD CONSTRAINT case_contacts_pref_lang_check CHECK (preferred_language IN ('en', 'zh', 'ms', 'ta'));

ALTER TABLE case_events ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT '';
ALTER TABLE case_events ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
ALTER TABLE case_events ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE case_events ADD COLUMN IF NOT EXISTS updated_by_label TEXT NOT NULL DEFAULT '';
ALTER TABLE case_events ADD COLUMN IF NOT EXISTS edit_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE case_events ADD COLUMN IF NOT EXISTS revision_count INT NOT NULL DEFAULT 1;
ALTER TABLE case_events ADD COLUMN IF NOT EXISTS withdrawn_at TIMESTAMPTZ;
ALTER TABLE case_events ADD COLUMN IF NOT EXISTS withdrawn_by UUID REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE case_events ADD COLUMN IF NOT EXISTS withdrawn_by_label TEXT NOT NULL DEFAULT '';
ALTER TABLE case_events ADD COLUMN IF NOT EXISTS withdraw_reason TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS case_event_revisions (
  id                   BIGSERIAL PRIMARY KEY,
  event_id             BIGINT NOT NULL REFERENCES case_events (id) ON DELETE CASCADE,
  revision_number      INT NOT NULL CHECK (revision_number >= 1),
  title                TEXT NOT NULL DEFAULT '',
  summary              TEXT NOT NULL,
  category             TEXT NOT NULL DEFAULT '',
  channel              TEXT,
  direction            TEXT,
  party                TEXT,
  outcome              TEXT,
  follow_up_commitment TEXT,
  follow_up_due        TIMESTAMPTZ,
  edited_by            UUID REFERENCES users (id) ON DELETE SET NULL,
  edited_by_label      TEXT NOT NULL DEFAULT '',
  edited_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  edit_reason          TEXT NOT NULL DEFAULT '',
  UNIQUE (event_id, revision_number)
);
CREATE INDEX IF NOT EXISTS case_event_revisions_ev ON case_event_revisions (event_id, revision_number DESC);

ALTER TABLE case_whatsapp_messages ADD COLUMN IF NOT EXISTS retry_of_message_id UUID REFERENCES case_whatsapp_messages (id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS case_whatsapp_drafts (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id            UUID NOT NULL REFERENCES cases (id) ON DELETE CASCADE,
  contact_id         UUID NOT NULL REFERENCES case_contacts (id) ON DELETE CASCADE,
  mode               TEXT NOT NULL DEFAULT 'freeform' CHECK (mode IN ('freeform', 'template')),
  template_name      TEXT,
  template_language  TEXT,
  template_variables JSONB NOT NULL DEFAULT '[]',
  body               TEXT NOT NULL DEFAULT '',
  updated_by         UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  updated_by_label   TEXT NOT NULL DEFAULT '',
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (case_id, contact_id, updated_by)
);
CREATE INDEX IF NOT EXISTS case_wa_drafts_case_user ON case_whatsapp_drafts (case_id, updated_by);
`

export const CASE_SCHEMA_V8 = `
ALTER TABLE case_whatsapp_messages ADD COLUMN IF NOT EXISTS business_phone_number_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE case_whatsapp_messages ADD COLUMN IF NOT EXISTS business_phone_e164 TEXT;
CREATE INDEX IF NOT EXISTS case_wa_unmatched_conv ON case_whatsapp_messages (from_phone_e164, business_phone_number_id, created_at DESC) WHERE match_status = 'unmatched';

CREATE TABLE IF NOT EXISTS whatsapp_conversation_routes (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_phone_e164        TEXT NOT NULL CHECK (sender_phone_e164 ~ '^\\+[1-9][0-9]{7,14}$'),
  business_phone_number_id TEXT NOT NULL DEFAULT 'default' CHECK (length(business_phone_number_id) BETWEEN 1 AND 80),
  business_phone_e164      TEXT,
  case_id                  UUID NOT NULL REFERENCES cases (id) ON DELETE CASCADE,
  contact_id               UUID REFERENCES case_contacts (id) ON DELETE SET NULL,
  route_source             TEXT NOT NULL DEFAULT 'explicit' CHECK (route_source IN ('explicit', 'unmatched_assigned', 'rerouted')),
  assigned_by              UUID REFERENCES users (id) ON DELETE SET NULL,
  assigned_by_label        TEXT NOT NULL DEFAULT '',
  reason                   TEXT NOT NULL DEFAULT '',
  active                   BOOLEAN NOT NULL DEFAULT true,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (sender_phone_e164, business_phone_number_id)
);
CREATE INDEX IF NOT EXISTS wa_conv_routes_case ON whatsapp_conversation_routes (case_id) WHERE active = true;
CREATE INDEX IF NOT EXISTS wa_conv_routes_sender ON whatsapp_conversation_routes (sender_phone_e164, business_phone_number_id) WHERE active = true;

CREATE OR REPLACE FUNCTION notify_whatsapp_sync() RETURNS trigger AS $$
BEGIN
  PERFORM pg_notify(
    'syncai_wa_sync',
    json_build_object(
      'type', CASE WHEN NEW.match_status = 'unmatched' THEN 'unmatched' ELSE 'message' END,
      'caseId', NEW.case_id,
      'matchStatus', NEW.match_status,
      'direction', NEW.direction,
      'status', NEW.status,
      'candidateCaseIds', COALESCE(NEW.candidate_case_ids[1:32], '{}'::uuid[])
    )::text
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_case_whatsapp_messages_notify ON case_whatsapp_messages;
CREATE TRIGGER trg_case_whatsapp_messages_notify
  AFTER INSERT OR UPDATE OF status, match_status, case_id, contact_id, acknowledged_at
  ON case_whatsapp_messages
  FOR EACH ROW
  EXECUTE FUNCTION notify_whatsapp_sync();
`

export const CASE_SCHEMA_V9 = `
ALTER TABLE case_whatsapp_messages
  ADD COLUMN IF NOT EXISTS sender_role TEXT CHECK (sender_role IS NULL OR sender_role IN ('manager', 'member', 'admin'));
ALTER TABLE case_whatsapp_messages
  ADD COLUMN IF NOT EXISTS send_method TEXT NOT NULL DEFAULT 'manual' CHECK (send_method IN ('manual', 'ai_assisted', 'retry', 'template', 'inbound'));

UPDATE case_whatsapp_messages
SET send_method = CASE
  WHEN direction = 'inbound' OR message_mode = 'inbound' THEN 'inbound'
  WHEN message_mode = 'template' THEN 'template'
  WHEN retry_of_message_id IS NOT NULL THEN 'retry'
  ELSE send_method
END
WHERE send_method = 'manual'
  AND (direction = 'inbound' OR message_mode IN ('inbound', 'template') OR retry_of_message_id IS NOT NULL);

UPDATE case_whatsapp_messages m
SET sender_role = u.role
FROM users u
WHERE m.sender_user_id = u.id
  AND m.sender_role IS NULL
  AND u.role IN ('manager', 'member', 'admin');

CREATE TABLE IF NOT EXISTS case_whatsapp_message_reads (
  message_id UUID NOT NULL REFERENCES case_whatsapp_messages(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id)
);
CREATE INDEX IF NOT EXISTS case_wa_reads_user ON case_whatsapp_message_reads (user_id, message_id);

INSERT INTO case_whatsapp_message_reads (message_id, user_id, read_at)
SELECT id, staff_read_by, staff_read_at
FROM case_whatsapp_messages
WHERE staff_read_by IS NOT NULL AND staff_read_at IS NOT NULL
ON CONFLICT (message_id, user_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS whatsapp_org_settings (
  id                          TEXT PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  display_phone_number        TEXT,
  business_display_name       TEXT NOT NULL DEFAULT 'EM Services / Town Council Operations Desk',
  ai_drafting_enabled         BOOLEAN NOT NULL DEFAULT true,
  allow_customer_replies_only BOOLEAN NOT NULL DEFAULT true,
  last_verified_at            TIMESTAMPTZ,
  last_verify_ok              BOOLEAN,
  last_verify_error           TEXT,
  updated_by                  UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO whatsapp_org_settings (id) VALUES ('default') ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION notify_whatsapp_sync() RETURNS trigger AS $$
BEGIN
  PERFORM pg_notify(
    'syncai_wa_sync',
    json_build_object(
      'type', CASE WHEN NEW.match_status = 'unmatched' THEN 'unmatched' ELSE 'message' END,
      'caseId', NEW.case_id,
      'contactId', NEW.contact_id,
      'senderUserId', NEW.sender_user_id,
      'matchStatus', NEW.match_status,
      'direction', NEW.direction,
      'status', NEW.status,
      'candidateCaseIds', COALESCE(NEW.candidate_case_ids[1:32], '{}'::uuid[])
    )::text
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
`

export const CASE_SCHEMA_V11 = `
  ALTER TABLE case_whatsapp_messages
    ADD COLUMN IF NOT EXISTS event_seq BIGSERIAL;
  CREATE INDEX IF NOT EXISTS case_whatsapp_messages_thread_order
    ON case_whatsapp_messages (case_id, contact_id, created_at DESC, event_seq DESC);

  UPDATE case_whatsapp_messages
  SET send_method = 'inbound'
  WHERE send_method = 'manual'
    AND direction = 'inbound'
    AND message_mode = 'inbound'
    AND provider_message_id IS NOT NULL;
`

export const CHANNELS = ['Phone', 'Email', 'SMS', 'In person', 'WhatsApp (manual)', 'Teams (manual)', 'Telegram (manual)']
export const CATEGORIES = ['Inspection', 'Maintenance', 'Resident Feedback', 'Contractor', 'Admin', 'Cleaning', 'Horticulture']
export const PARTY_TYPES = ['resident', 'contractor', 'agency', 'internal']
export const CHECKPOINT_KINDS = ['inspection', 'resident', 'contractor', 'appointment', 'other']
export const EVIDENCE_TYPES = ['Photo', 'Document', 'Report', 'Inspection Report', 'Completion Record', 'Resident Acknowledgement']

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const STAGE_LABEL = { open: 'Open', in_progress: 'In progress', pending_external: 'Blocked', ready_for_closure: 'Closure ready', closed: 'Closed & audited', cancelled: 'Cancelled' }
const URGENCY_LABEL = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' }
const ARCHIVED_MODES = ['active', 'archived', 'cancelled', 'all']

const MANAGED_TEAMS = `SELECT team_id FROM team_memberships WHERE user_id = $1 AND kind = 'manager'`
const SCOPE = {
  manager: `c.team_id IN (${MANAGED_TEAMS})`,
  member: `c.owner_id = $1 AND c.team_id IN (SELECT team_id FROM team_memberships WHERE user_id = $1 AND kind = 'member')`,
}
const scopeOf = (user) => {
  if (user.status !== 'active' || !SCOPE[user.role]) throw new RuleError(403, 'no_case_access', 'You do not have access to cases.')
  return SCOPE[user.role]
}

const CASE_COLUMNS = `c.id, c.number, c.title, c.category, c.stage, c.team_id AS "teamId", c.owner_id AS "ownerId",
  c.estate, c.block, c.location AS unit, c.urgency, c.description, c.deadline, c.follow_up_due AS "followUpDue",
  c.version, c.archived_at AS "archivedAt", c.archive_reason AS "archiveReason",
  c.cancelled_at AS "cancelledAt", c.cancelled_by AS "cancelledBy", c.cancel_reason AS "cancelReason",
  c.pre_cancel_stage AS "preCancelStage",
  c.created_at AS "createdAt", c.updated_at AS "updatedAt"`

const CREATE_TEAMS = `
  SELECT t.id, t.name,
         json_agg(json_build_object('id', u.id, 'name', coalesce(u.display_name, u.email, 'Officer'))
                  ORDER BY u.id = $1 DESC, lower(coalesce(u.display_name, u.email))) AS officers
  FROM team_memberships mine
  JOIN teams t ON t.id = mine.team_id
  JOIN team_memberships m ON m.team_id = t.id
  JOIN users u ON u.id = m.user_id AND u.status = 'active'
  WHERE mine.user_id = $1
    AND ((mine.kind = 'manager' AND (m.kind = 'member' OR m.user_id = $1)) OR (mine.kind = 'member' AND m.user_id = $1))
  GROUP BY t.id
  ORDER BY lower(t.name)`

const TEAM_OFFICERS = `
  SELECT u.id, coalesce(u.display_name, u.email, 'Officer') AS name
  FROM team_memberships m
  JOIN users u ON u.id = m.user_id AND u.status = 'active'
  WHERE m.team_id = $1 AND m.kind IN ('member', 'manager')
  ORDER BY lower(coalesce(u.display_name, u.email))`

function when(value, field, { optional = false } = {}) {
  if ((value === undefined || value === null || value === '') && optional) return null
  const d = typeof value === 'string' ? new Date(value) : null
  if (!d || Number.isNaN(d.getTime()) || Math.abs(d - Date.now()) > 5 * 365 * 86_400_000) {
    throw new RuleError(400, 'invalid_input', `${field} must be a valid date and time.`)
  }
  return d.toISOString()
}

function text(value, field, max, { optional = false } = {}) {
  const s = typeof value === 'string' ? value.trim() : ''
  if (!s && optional && (value === undefined || value === null || typeof value === 'string')) return ''
  if (!s || s.length > max) throw new RuleError(400, 'invalid_input', `${field} must be 1 to ${max} characters.`)
  return s
}

function uuidOrNull(value, field, { optional = false } = {}) {
  if ((value === undefined || value === null || value === '') && optional) return null
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw new RuleError(400, 'invalid_input', `${field} must be a valid identifier.`)
  }
  return value
}

function bool(value, field, fallback) {
  if (value === undefined) return fallback
  if (typeof value !== 'boolean') throw new RuleError(400, 'invalid_input', `${field} must be true or false.`)
  return value
}

function assertManager(user, message = 'Only an active manager can perform this action.') {
  if (user.role !== 'manager') throw new RuleError(403, 'manager_only', message)
}

function assertEditable(kase) {
  if (kase.archivedAt) throw new RuleError(409, 'case_archived', 'Restore this archived case before modifying it.')
  if (kase.cancelledAt || caseStage(kase) === 'cancelled') throw new RuleError(409, 'case_cancelled', 'Reinstate this cancelled case before modifying it.')
  if (caseStage(kase) === 'closed') throw new RuleError(409, 'case_closed', 'Closed cases cannot be modified directly.')
}

function assertVersion(kase, expectedVersion) {
  if (expectedVersion === undefined || expectedVersion === null) return
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw new RuleError(400, 'invalid_input', 'expectedVersion must be a positive integer.')
  }
  if (expectedVersion !== kase.version) {
    throw new RuleError(409, 'concurrent_modification', 'This case was updated by someone else. Refresh and review the latest record before saving.')
  }
}

const fmtAuditTime = (iso) => (iso ? new Date(iso).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : 'None')
const formatDuration = (minutes) => {
  const m = Math.abs(minutes)
  if (m >= 48 * 60) return `${Math.floor(m / 1440)} d ${Math.floor((m % 1440) / 60)} h`
  if (m >= 60) return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`
  return `${m} min`
}

export function createCaseStore(pool, { whatsapp = null, webhookRetry = undefined, onWhatsAppSync = null } = {}) {
  async function transaction(fn) {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const result = await fn(client)
      await client.query('COMMIT')
      return result
    } catch (err) {
      await client.query('ROLLBACK')
      throw err
    } finally {
      client.release()
    }
  }

  async function hydrate(db, rows, { summaryOnly = false, userId = null, userRole = null } = {}) {
    if (!rows.length) return []
    const ids = rows.map((r) => r.id)
    const q = async (sql, params = [ids]) => (await db.query(sql, params)).rows
    const contacts = await q(
      `SELECT id, case_id AS "caseId", name, contact_type AS "contactType", active
       FROM case_contacts WHERE case_id = ANY($1)
       ORDER BY active DESC, CASE contact_type WHEN 'resident' THEN 0 WHEN 'contractor' THEN 1 WHEN 'agency' THEN 2 ELSE 3 END, created_at, id`,
    )
    const blockers = await q(`SELECT id, case_id AS "caseId", title, responsible_party AS "responsibleParty", party_type AS "partyType",
      due, resolved, recorded_at AS "recordedAt", resolved_at AS "resolvedAt", suggested_action AS "suggestedAction",
      resolution_note AS "resolutionNote", withdrawn_at AS "withdrawnAt", withdraw_reason AS "withdrawReason"
      FROM case_blockers WHERE case_id = ANY($1) ORDER BY recorded_at, id`)
    const checkpoints = await q(`SELECT id, case_id AS "caseId", kind, title, responsible_party AS "responsibleParty", due, completed, completed_at AS "completedAt",
      required_for_closure AS "requiredForClosure", requires_manager AS "requiresManager",
      depends_on_id AS "dependsOnId", completion_notes AS "completionNotes",
      withdrawn_at AS "withdrawnAt", withdraw_reason AS "withdrawReason"
      FROM case_checkpoints WHERE case_id = ANY($1) ORDER BY position, created_at, id`)
    const evidence = await q(`SELECT e.id, e.case_id AS "caseId", e.title, e.description, e.file_name AS "fileName", e.type, e.size,
      e.mime_type AS "mimeType", e.size_bytes AS "sizeBytes", e.status, e.required_for_closure AS "requiredForClosure",
      e.current_revision AS "currentRevision",
      e.uploaded_at AS "uploadedAt", e.uploaded_by AS "uploadedBy", e.verified_by AS "verifiedBy", e.verified_at AS "verifiedAt",
      e.rejected_by AS "rejectedBy", e.rejected_at AS "rejectedAt", e.rejection_reason AS "rejectionReason",
      e.withdrawn_at AS "withdrawnAt", e.withdraw_reason AS "withdrawReason",
      EXISTS (SELECT 1 FROM case_evidence_files f WHERE f.evidence_id = e.id) AS "hasFile"
      FROM case_evidence e WHERE e.case_id = ANY($1) ORDER BY e.title, e.id`)

    const evidenceRevMap = new Map()
    if (!summaryOnly && evidence.length) {
      const evIds = evidence.map((e) => e.id)
      const evRevs = await q(
        `SELECT id, evidence_id AS "evidenceId", revision_number AS "revisionNumber",
                file_name AS "fileName", size_label AS "sizeLabel", content_type AS "contentType",
                size_bytes AS "sizeBytes", uploaded_by AS "uploadedBy", uploaded_at AS "uploadedAt",
                verification_status AS "verificationStatus", verified_by AS "verifiedBy", verified_at AS "verifiedAt",
                rejected_by AS "rejectedBy", rejected_at AS "rejectedAt", rejection_reason AS "rejectionReason",
                replace_reason AS "replaceReason"
         FROM case_evidence_revisions WHERE evidence_id = ANY($1) ORDER BY revision_number DESC`,
        [evIds],
      )
      for (const rev of evRevs) {
        const list = evidenceRevMap.get(rev.evidenceId) ?? []
        list.push(rev)
        evidenceRevMap.set(rev.evidenceId, list)
      }
    }

    // WhatsApp messages and phone numbers are NEVER hydrated into general case list responses; only aggregate counts load here.
    const waStats = await q(`SELECT m.case_id AS "caseId",
      count(*) FILTER (
        WHERE m.direction = 'inbound' AND m.match_status = 'matched'
          AND (
            ($2::uuid IS NULL AND m.staff_read_at IS NULL)
            OR ($2::uuid IS NOT NULL AND NOT EXISTS (
              SELECT 1 FROM case_whatsapp_message_reads r WHERE r.message_id = m.id AND r.user_id = $2
            ))
          )
      )::int AS "whatsappUnreadCount",
      count(*) FILTER (
        WHERE m.direction = 'outbound' AND m.match_status = 'matched' AND m.status IN ('failed', 'delivery_unknown')
          AND NOT EXISTS (
            SELECT 1 FROM case_whatsapp_messages r
            WHERE r.retry_of_message_id = m.id AND r.status IN ('sending', 'accepted', 'sent', 'delivered', 'read')
          )
          AND NOT EXISTS (
            SELECT 1 FROM case_whatsapp_messages newer
            WHERE newer.case_id = m.case_id
              AND newer.contact_id = m.contact_id
              AND newer.match_status = 'matched'
              AND newer.created_at > m.created_at
              AND (
                newer.direction = 'inbound'
                OR (newer.direction = 'outbound' AND newer.status IN ('accepted', 'sent', 'delivered', 'read'))
              )
          )
      )::int AS "whatsappAlertCount",
      count(*) FILTER (WHERE m.direction = 'inbound' AND m.match_status = 'matched' AND m.acknowledged_at IS NULL)::int AS "whatsappUnackedCount",
      count(DISTINCT m.contact_id) FILTER (
        WHERE m.direction = 'inbound' AND m.match_status = 'matched' AND m.contact_id IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM case_whatsapp_messages rep
            WHERE rep.case_id = m.case_id
              AND rep.contact_id = m.contact_id
              AND rep.match_status = 'matched'
              AND rep.direction = 'outbound'
              AND rep.status IN ('accepted', 'sent', 'delivered', 'read')
              AND (
                date_trunc('second', rep.created_at) > date_trunc('second', m.created_at)
                OR (date_trunc('second', rep.created_at) = date_trunc('second', m.created_at) AND rep.event_seq > m.event_seq)
              )
          )
      )::int AS "whatsappAwaitingReplyCount",
      count(*) FILTER (WHERE m.match_status = 'matched')::int AS "whatsappTotalCount",
      max(m.created_at) FILTER (WHERE m.match_status = 'matched') AS "lastWhatsappAt"
      FROM case_whatsapp_messages m WHERE m.case_id = ANY($1) GROUP BY m.case_id`, [ids, userId])

    let events = []
    let history = []
    let summaryCounts = []
    const eventRevMap = new Map()
    if (summaryOnly) {
      events = await q(`SELECT DISTINCT ON (case_id) id::text AS id, case_id AS "caseId", at, kind, type, title, summary, source, actor_label AS actor
        FROM case_events WHERE case_id = ANY($1) AND kind = 'timeline' AND withdrawn_at IS NULL ORDER BY case_id, at DESC, id DESC`)
      summaryCounts = await q(`SELECT case_id AS "caseId",
        count(*) FILTER (WHERE kind = 'timeline')::int AS "timelineCount",
        count(*) FILTER (WHERE kind = 'communication')::int AS "communicationsCount"
        FROM case_events WHERE case_id = ANY($1) AND withdrawn_at IS NULL GROUP BY case_id`)
    } else {
      events = await q(`SELECT id::text AS id, case_id AS "caseId", at, kind, type, title, summary, category, source, channel, direction, party,
        contact_id AS "contactId", outcome, follow_up_commitment AS "followUpCommitment", follow_up_due AS "followUpDue",
        actor_id AS "actorId", actor_label AS actor, updated_at AS "updatedAt", updated_by_label AS "updatedByLabel",
        edit_reason AS "editReason", revision_count AS "revisionCount",
        withdrawn_at AS "withdrawnAt", withdrawn_by_label AS "withdrawnByLabel", withdraw_reason AS "withdrawReason"
        FROM case_events WHERE case_id = ANY($1) ORDER BY at, id`)
      if (events.length) {
        const evNumIds = events.map((e) => Number(e.id)).filter((n) => Number.isFinite(n))
        if (evNumIds.length) {
          const evRevs = await q(
            `SELECT id::text AS id, event_id::text AS "eventId", revision_number AS "revisionNumber",
                    title, summary, category, channel, direction, party, outcome,
                    follow_up_commitment AS "followUpCommitment", follow_up_due AS "followUpDue",
                    edited_by_label AS "editedByLabel", edited_at AS "editedAt", edit_reason AS "editReason"
             FROM case_event_revisions WHERE event_id = ANY($1) ORDER BY revision_number DESC`,
            [evNumIds],
          )
          for (const rev of evRevs) {
            const list = eventRevMap.get(rev.eventId) ?? []
            list.push(rev)
            eventRevMap.set(rev.eventId, list)
          }
        }
      }
      history = await q(`SELECT id::text AS id, case_id AS "caseId", at, actor_label AS actor, action, field, before_value AS before,
        after_value AS after, reason FROM case_history WHERE case_id = ANY($1) AND field IS NOT NULL ORDER BY id`)
    }

    const of = (list, id) => list.filter((x) => x.caseId === id).map(({ caseId, ...rest }) => rest)
    const waByCase = new Map(waStats.map((w) => [w.caseId, w]))
    const cntByCase = new Map(summaryCounts.map((s) => [s.caseId, s]))

    let linkedDuties = []
    if (userId) {
      const hasDuties = (await db.query("SELECT to_regclass('duties') IS NOT NULL AS ok")).rows[0]?.ok
      if (hasDuties) {
        const dutyRows = await q(
          `SELECT d.case_id AS "caseId",
                  a.id AS "assignmentId",
                  d.id AS "dutyId",
                  a.officer_id AS "officerId",
                  coalesce(nullif(o.display_name, ''), o.email, 'Officer') AS "officerName",
                  a.type,
                  a.start_at AS "startAt",
                  a.end_at AS "endAt",
                  a.cancelled_at AS "cancelledAt",
                  d.title,
                  d.category,
                  d.deadline,
                  d.duration_minutes AS "durationMinutes",
                  d.location,
                  EXISTS (
                    SELECT 1 FROM schedule_entries scheduled
                    WHERE scheduled.assignment_id = a.id AND scheduled.active
                  ) AS scheduled,
                  ${progressColumns} AS effort
           FROM duties d
           JOIN duty_assignments a ON a.duty_id = d.id
           JOIN users o ON o.id = a.officer_id
           JOIN cases c ON c.id = d.case_id AND c.team_id = a.team_id
           ${progressJoins}
           WHERE d.case_id = ANY($1)
             AND ($3::boolean OR a.officer_id = $2)
           ORDER BY a.cancelled_at IS NOT NULL, coalesce(a.start_at, d.deadline, d.created_at) ASC, a.id`,
          [ids, userId, userRole === 'manager'],
        )
        linkedDuties = dutyRows.map(({ effort, ...d }) => {
          const progress = effortBalance(effort)
          const status = d.cancelledAt
            ? 'cancelled'
            : progress.status === 'completed'
              ? 'completed'
              : progress.reviewRequired
                ? 'review'
                : progress.unscheduledMinutes > 0
                  ? 'unscheduled'
                  : d.type === 'fixed'
                    ? 'protected'
                    : 'scheduled'
          return {
            id: d.assignmentId,
            assignmentId: d.assignmentId,
            dutyId: d.dutyId,
            caseId: d.caseId,
            officerId: d.officerId,
            officerName: d.officerName,
            type: d.type,
            title: d.title,
            category: d.category,
            status,
            startAt: d.startAt,
            endAt: d.endAt,
            deadline: d.deadline,
            durationMinutes: d.durationMinutes,
            location: d.location || '',
            progress: {
              estimatedMinutes: progress.requiredMinutes,
              plannedMinutes: progress.plannedMinutes,
              completedMinutes: progress.completedMinutes,
              unscheduledMinutes: progress.unscheduledMinutes,
              recorded: progress.recorded,
            },
          }
        })
      }
    }

    return rows.map((r) => {
      const ev = of(events, r.id)
      const caseContacts = of(contacts, r.id)
      const activeContacts = caseContacts.filter((c) => c.active !== false)
      const firstContact = activeContacts[0] ?? caseContacts[0] ?? null
      const wa = waByCase.get(r.id)
      const cnt = cntByCase.get(r.id)
      return {
        ...r,
        resident: firstContact ? { name: firstContact.name } : null,
        contactCount: activeContacts.length,
        whatsappUnreadCount: wa?.whatsappUnreadCount ?? 0,
        whatsappAlertCount: wa?.whatsappAlertCount ?? 0,
        whatsappUnackedCount: wa?.whatsappUnackedCount ?? 0,
        whatsappAwaitingReplyCount: wa?.whatsappAwaitingReplyCount ?? 0,
        whatsappTotalCount: wa?.whatsappTotalCount ?? 0,
        lastWhatsappAt: wa?.lastWhatsappAt ?? null,
        detailHydrated: !summaryOnly,
        ...(summaryOnly && {
          timelineCount: cnt?.timelineCount ?? 0,
          communicationsCount: cnt?.communicationsCount ?? 0,
        }),
        taskRefs: [],
        linkedDuties: of(linkedDuties, r.id),
        blockers: of(blockers, r.id),
        checkpoints: of(checkpoints, r.id),
        evidence: of(evidence, r.id).map((item) => ({
          ...item,
          ...(summaryOnly ? {} : { revisions: evidenceRevMap.get(item.id) ?? [] }),
        })),
        timeline: summaryOnly
          ? ev.map(({ id, at, type, title, summary, source, actor }) => ({ id, at, type, title, summary, source, actor }))
          : ev.filter((e) => e.kind === 'timeline').map(({
            id, at, type, title, summary, category, source, actor, actorId,
            updatedAt, updatedByLabel, editReason, revisionCount, withdrawnAt, withdrawnByLabel, withdrawReason,
          }) => ({
            id, at, type, title, summary, category: category || '', source, actor, actorId,
            updatedAt, updatedByLabel, editReason, revisionCount: revisionCount ?? 1,
            withdrawnAt, withdrawnByLabel, withdrawReason,
            revisions: eventRevMap.get(id) ?? [],
          })),
        communications: summaryOnly
          ? []
          : ev.filter((e) => e.kind === 'communication').map(({
            id, at, channel, direction, party, contactId, summary, outcome, followUpCommitment, followUpDue, actor, actorId,
            updatedAt, updatedByLabel, editReason, revisionCount, withdrawnAt, withdrawnByLabel, withdrawReason,
          }) => ({
            id, at, channel, direction, party, contactId: contactId ?? null, summary, outcome, followUpCommitment, followUpDue, actor, actorId,
            updatedAt, updatedByLabel, editReason, revisionCount: revisionCount ?? 1,
            withdrawnAt, withdrawnByLabel, withdrawReason,
            revisions: eventRevMap.get(id) ?? [],
          })),
        history: summaryOnly
          ? []
          : of(history, r.id).map((h) => (h.field === 'stage' ? { ...h, field: 'Stage', before: STAGE_LABEL[h.before] ?? h.before, after: STAGE_LABEL[h.after] ?? h.after } : h)),
        // Approval requests require the Approvals & Audit backend workflow, which is not yet integrated.
        pendingRequest: null,
      }
    })
  }

  const actorLabel = (user) => user.displayName || user.email || 'Unknown'

  async function recordCaseHistory(db, caseId, user, action, { field = null, before = null, after = null, reason = null } = {}) {
    await db.query(
      `INSERT INTO case_history (case_id, actor_id, actor_label, action, field, before_value, after_value, reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [caseId, user.id, actorLabel(user), action, field, before, after, reason],
    )
  }

  async function recordAdminActivity(db, caseId, user, action) {
    const actionType = action === 'case_created' ? action : `case_${action}`
    await db.query(
      'INSERT INTO activity (actor_id, action, details) VALUES ($1, $2, $3)',
      [user.id, actionType, { caseId }],
    )
  }

  async function audit(db, caseId, user, action, historyEntry = {}) {
    await recordCaseHistory(db, caseId, user, action, historyEntry)
    await recordAdminActivity(db, caseId, user, action)
  }

  function change(user, id, fn, { allowClosed = false, allowArchived = false, allowCancelled = false } = {}) {
    const scope = scopeOf(user)
    return transaction(async (db) => {
      const row = (await db.query(`SELECT ${CASE_COLUMNS} FROM cases c WHERE c.id = $2 AND ${scope} FOR UPDATE OF c`, [user.id, id])).rows[0]
      if (!row) throw new RuleError(404, 'case_not_found', 'Case not found.')
      const [kase] = await hydrate(db, [row], { userId: user.id, userRole: user.role })
      if (!allowArchived && kase.archivedAt) throw new RuleError(409, 'case_archived', 'Restore this archived case before modifying it.')
      if (!allowCancelled && (kase.cancelledAt || caseStage(kase) === 'cancelled')) {
        throw new RuleError(409, 'case_cancelled', 'Reinstate this cancelled case before modifying it.')
      }
      if (!allowClosed && caseStage(kase) === 'closed') throw new RuleError(409, 'case_closed', 'Closed cases cannot be modified directly.')
      await fn(db, kase)
      await db.query('UPDATE cases SET version = version + 1, updated_at = now() WHERE id = $1', [id])
      const fresh = (await db.query(
        `SELECT ${CASE_COLUMNS}, coalesce(archiver.display_name, archiver.email) AS "archivedByName",
                coalesce(canceller.display_name, canceller.email) AS "cancelledByName"
         FROM cases c
         LEFT JOIN users archiver ON archiver.id = c.archived_by
         LEFT JOIN users canceller ON canceller.id = c.cancelled_by
         WHERE c.id = $1`,
        [id],
      )).rows
      return (await hydrate(db, fresh, { userId: user.id, userRole: user.role }))[0]
    })
  }

  async function syncStageAfterBlockerChange(db, kase, user, reason) {
    const remaining = (await db.query(
      'SELECT count(*)::int AS n FROM case_blockers WHERE case_id = $1 AND NOT resolved AND withdrawn_at IS NULL',
      [kase.id],
    )).rows[0].n
    if (remaining === 0 && kase.stage === 'pending_external') {
      await db.query("UPDATE cases SET stage = 'in_progress' WHERE id = $1", [kase.id])
      await recordCaseHistory(db, kase.id, user, 'stage_changed', {
        field: 'stage', before: 'pending_external', after: 'in_progress', reason,
      })
    }
  }

  async function fetchScopedCases(db, user, { archived = 'active', summaryOnly = false } = {}) {
    const scope = scopeOf(user)
    const archiveWhere = archived === 'archived'
      ? 'c.archived_at IS NOT NULL'
      : archived === 'cancelled'
        ? "c.archived_at IS NULL AND (c.cancelled_at IS NOT NULL OR c.stage = 'cancelled')"
        : archived === 'all'
          ? 'true'
          : "c.archived_at IS NULL AND c.cancelled_at IS NULL AND c.stage <> 'cancelled'"
    const rows = (await db.query(
      `SELECT ${CASE_COLUMNS}, coalesce(archiver.display_name, archiver.email) AS "archivedByName",
              coalesce(canceller.display_name, canceller.email) AS "cancelledByName"
       FROM cases c
       LEFT JOIN users archiver ON archiver.id = c.archived_by
       LEFT JOIN users canceller ON canceller.id = c.cancelled_by
       WHERE ${scope} AND ${archiveWhere}
       ORDER BY c.deadline NULLS LAST, c.number`,
      [user.id],
    )).rows
    return hydrate(db, rows, { summaryOnly, userId: user.id, userRole: user.role })
  }

  async function getWhatsAppIntegrationStatus({ whatsappSync = null } = {}) {
    const base = whatsapp?.getPublicStatus?.() ?? {
      enabled: false,
      outboundConfigured: false,
      templatesConfigured: false,
      wabaConfigured: false,
      webhookConfigured: false,
      webhookReceiving: false,
      webhookUrlConfigured: false,
      displayPhoneNumber: null,
      allowlistActive: false,
      allowlistCount: 0,
      apiVersion: 'v22.0',
      retentionDays: 180,
    }
    const [orgRow, whRow, msgAgg, latestErr, observedBizRaw] = await Promise.all([
      pool.query(
        `SELECT display_phone_number AS "displayPhoneNumber",
                business_display_name AS "businessDisplayName",
                ai_drafting_enabled AS "aiDraftingEnabled",
                allow_customer_replies_only AS "allowCustomerRepliesOnly",
                last_verified_at AS "lastVerifiedAt",
                last_verify_ok AS "lastVerifyOk",
                last_verify_error AS "lastVerifyError",
                updated_at AS "settingsUpdatedAt"
         FROM whatsapp_org_settings WHERE id = 'default'`,
      ).then((r) => r.rows[0] ?? null).catch(() => null),
      pool.query(
        `SELECT received_at AS "lastWebhookAt", processing_status AS "lastWebhookStatus"
         FROM whatsapp_webhook_events
         ORDER BY received_at DESC LIMIT 1`,
      ).then((r) => r.rows[0] ?? null).catch(() => null),
      pool.query(
        `SELECT max(created_at) FILTER (WHERE direction = 'inbound' AND match_status = 'matched') AS "lastInboundAt",
                max(created_at) FILTER (WHERE direction = 'outbound' AND status IN ('accepted', 'sent', 'delivered', 'read')) AS "lastOutboundAt"
         FROM case_whatsapp_messages`,
      ).then((r) => r.rows[0] ?? null).catch(() => null),
      pool.query(
        `SELECT m.error_code AS "errorCode", m.error_message AS "errorMessage", m.created_at AS at
         FROM case_whatsapp_messages m
         WHERE m.direction = 'outbound' AND m.status = 'failed'
           AND m.created_at >= COALESCE((
             SELECT max(ok.created_at) FROM case_whatsapp_messages ok
             WHERE ok.direction = 'outbound' AND ok.status IN ('accepted', 'sent', 'delivered', 'read')
           ), '1970-01-01'::timestamptz)
         ORDER BY m.created_at DESC LIMIT 1`,
      ).then((r) => r.rows[0] ?? null).catch(() => null),
      pool.query(
        `SELECT business_phone_e164 AS "businessPhoneE164"
         FROM case_whatsapp_messages
         WHERE business_phone_e164 IS NOT NULL
         ORDER BY created_at DESC LIMIT 1`,
      ).then((r) => r.rows[0]?.businessPhoneE164 ?? null).catch(() => null),
    ])
    const baseDisplay = base.displayPhoneNumber ? (normalizeOrgDisplayPhone(base.displayPhoneNumber) || base.displayPhoneNumber) : null
    const storedDisplay = orgRow?.displayPhoneNumber ? (normalizeOrgDisplayPhone(orgRow.displayPhoneNumber) || orgRow.displayPhoneNumber) : null
    const observedDisplay = observedBizRaw ? (normalizeOrgDisplayPhone(observedBizRaw) || observedBizRaw) : null
    const displayNumber = baseDisplay || storedDisplay || observedDisplay || null
    const lastError = latestErr
      ? { code: latestErr.errorCode || null, message: sanitizeMetaDetail(latestErr.errorMessage || ''), at: latestErr.at }
      : orgRow?.lastVerifyOk === false && orgRow?.lastVerifyError
        ? { code: 'verify_failed', message: sanitizeMetaDetail(orgRow.lastVerifyError), at: orgRow.lastVerifiedAt }
        : null
    return {
      ...base,
      displayPhoneNumber: displayNumber,
      businessDisplayName: orgRow?.businessDisplayName || 'EM Services / Town Council Operations Desk',
      aiDraftingEnabled: orgRow?.aiDraftingEnabled !== false,
      allowCustomerRepliesOnly: orgRow?.allowCustomerRepliesOnly !== false,
      lastVerifiedAt: orgRow?.lastVerifiedAt ?? null,
      lastVerifyOk: orgRow?.lastVerifyOk ?? null,
      lastVerifyError: orgRow?.lastVerifyError ?? null,
      settingsUpdatedAt: orgRow?.settingsUpdatedAt ?? null,
      lastWebhookAt: whRow?.lastWebhookAt ?? null,
      lastWebhookStatus: whRow?.lastWebhookStatus ?? null,
      lastInboundAt: msgAgg?.lastInboundAt ?? null,
      lastOutboundAt: msgAgg?.lastOutboundAt ?? null,
      lastErrorCode: lastError?.code ?? null,
      lastErrorMessage: lastError?.message ?? null,
      lastErrorAt: lastError?.at ?? null,
      realtimeSync: whatsappSync ? { listening: Boolean(whatsappSync.stats?.pgListening), activeStreams: whatsappSync.stats?.subscribers ?? 0 } : null,
    }
  }

  const webhookMaxTotalMs = Math.max(10, Number(webhookRetry?.maxTotalMs ?? DEFAULT_DB_RETRY.maxTotalMs))
  const webhookTransaction = (fn, perCallOpts = {}) =>
    runTransactionBeforeBeginRetry(pool, fn, {
      onRetry: (err, attempt, max) => console.warn(`Webhook DB connect retry ${attempt}/${max} (${err.code || err.message})`),
      ...webhookRetry,
      ...perCallOpts,
    })

  const comms = createCaseCommsStore({ pool, scopeOf, transaction, webhookTransaction, webhookMaxTotalMs, hydrate, audit, recordCaseHistory, actorLabel, text, bool, when, whatsapp, getEnrichedWhatsAppStatus: getWhatsAppIntegrationStatus, onWhatsAppSync })

  return {
    async list(user, query = {}) {
      const scope = scopeOf(user)
      const summaryOnly = query.summary === '1' || query.summary === 'true'
      const archived = query.archived ?? 'active'
      if (!ARCHIVED_MODES.includes(archived)) throw new RuleError(400, 'invalid_input', `archived must be one of ${ARCHIVED_MODES.join(', ')}.`)
      const qText = query.q !== undefined ? text(query.q, 'q', 120, { optional: true }).toLowerCase() : ''
      const estate = query.estate !== undefined ? text(query.estate, 'estate', 80, { optional: true }) : ''
      const block = query.block !== undefined ? text(query.block, 'block', 80, { optional: true }) : ''
      const urgency = query.urgency !== undefined && query.urgency !== '' ? query.urgency : null
      const stage = query.stage !== undefined && query.stage !== '' ? query.stage : null
      const ownerId = query.ownerId !== undefined && query.ownerId !== '' ? uuidOrNull(query.ownerId, 'ownerId') : null
      const unreadComms = query.unreadComms === '1' || query.unreadComms === 'true'
      const requestedTeamId = typeof query.teamId === 'string' && UUID.test(query.teamId) ? query.teamId : null
      if (urgency && !URGENCIES.includes(urgency)) throw new RuleError(400, 'invalid_input', `urgency must be one of ${URGENCIES.join(', ')}.`)
      if (stage && !STAGES.includes(stage)) throw new RuleError(400, 'invalid_input', `stage must be one of ${STAGES.join(', ')}.`)

      const teams = (await pool.query(CREATE_TEAMS, [user.id])).rows
      let cases = await fetchScopedCases(pool, user, { archived, summaryOnly })
      if (requestedTeamId && teams.some((t) => t.id === requestedTeamId)) {
        cases = cases.filter((c) => c.teamId === requestedTeamId)
      }
      if (ownerId) cases = cases.filter((c) => c.ownerId === ownerId)
      if (qText) {
        cases = cases.filter((c) =>
          c.number.toLowerCase().includes(qText) ||
          c.title.toLowerCase().includes(qText) ||
          (c.estate || '').toLowerCase().includes(qText) ||
          (c.block || '').toLowerCase().includes(qText) ||
          (c.unit || '').toLowerCase().includes(qText))
      }
      if (estate) cases = cases.filter((c) => c.estate === estate)
      if (block) cases = cases.filter((c) => c.block === block)
      if (urgency) cases = cases.filter((c) => c.urgency === urgency)
      if (stage) cases = cases.filter((c) => caseStage(c) === stage)
      if (unreadComms) {
        cases = cases.filter((c) =>
          (c.whatsappUnreadCount || 0) > 0 || (c.whatsappAlertCount || 0) > 0 || (c.whatsappUnackedCount || 0) > 0)
      }

      const archivedCount = (await pool.query(
        `SELECT count(*)::int AS n FROM cases c WHERE ${scope} AND c.archived_at IS NOT NULL`,
        [user.id],
      )).rows[0].n

      const cancelledCount = (await pool.query(
        `SELECT count(*)::int AS n FROM cases c WHERE ${scope} AND c.archived_at IS NULL AND (c.cancelled_at IS NOT NULL OR c.stage = 'cancelled')`,
        [user.id],
      )).rows[0].n

      const workloadByOfficer = (await pool.query(
        `SELECT c.owner_id AS "ownerId",
                count(*)::int AS "activeCases",
                count(*) FILTER (WHERE c.urgency = 'critical')::int AS "criticalCases",
                count(*) FILTER (WHERE c.deadline IS NOT NULL AND c.deadline < now())::int AS "overdueCases",
                count(*) FILTER (WHERE c.stage = 'pending_external' OR EXISTS (
                  SELECT 1 FROM case_blockers b WHERE b.case_id = c.id AND NOT b.resolved AND b.withdrawn_at IS NULL
                ))::int AS "blockedCases"
         FROM cases c
         WHERE ${scope}
           AND c.archived_at IS NULL
           AND c.cancelled_at IS NULL
           AND c.stage NOT IN ('closed', 'cancelled')
         GROUP BY c.owner_id`,
        [user.id],
      )).rows

      const canTriageUnknown = ['admin', 'manager'].includes(user.role)
      const unmatchedStats = (await pool.query(
        `SELECT count(*)::int AS n,
                count(DISTINCT (coalesce(m.from_phone_e164, m.id::text) || '|' || coalesce(m.business_phone_number_id, 'default')))::int AS conversations
         FROM case_whatsapp_messages m
         WHERE m.match_status = 'unmatched'
           AND (
             ($2::boolean AND cardinality(m.candidate_case_ids) = 0)
             OR EXISTS (SELECT 1 FROM unnest(m.candidate_case_ids) cid JOIN cases c ON c.id = cid
                        WHERE ${scope} AND c.archived_at IS NULL AND c.cancelled_at IS NULL AND c.stage <> 'cancelled')
           )`,
        [user.id, canTriageUnknown],
      )).rows[0]
      const unmatchedWhatsappCount = unmatchedStats?.n ?? 0
      const unmatchedConversationCount = unmatchedStats?.conversations ?? unmatchedWhatsappCount

      const officers = (await pool.query(
        `SELECT u.id, coalesce(u.display_name, u.email, 'Officer') AS name FROM users u
         WHERE u.id = $1
            OR u.id IN (SELECT m.user_id FROM team_memberships m WHERE m.kind = 'member' AND m.team_id IN (${MANAGED_TEAMS}))
            OR u.id IN (SELECT c.owner_id FROM cases c WHERE ${scope})
         ORDER BY u.id = $1 DESC, lower(coalesce(u.display_name, u.email))`,
        [user.id],
      )).rows
      const managedOfficerIds = user.role === 'manager' ? officers.map((o) => o.id).filter((id) => id !== user.id) : []
      const reassignableOfficers = user.role === 'manager'
        ? (await pool.query(
          `SELECT m.team_id AS "teamId", u.id, coalesce(u.display_name, u.email, 'Officer') AS name, m.kind AS role
           FROM team_memberships m
           JOIN users u ON u.id = m.user_id AND u.status = 'active'
           WHERE m.team_id IN (${MANAGED_TEAMS})
             AND m.kind IN ('member', 'manager')
             AND u.id <> $1
           ORDER BY lower(coalesce(u.display_name, u.email))`,
          [user.id],
        )).rows
        : []
      return {
        cases,
        archivedCount,
        cancelledCount,
        workloadByOfficer,
        unmatchedWhatsappCount,
        unmatchedConversationCount,
        whatsappStatus: await getWhatsAppIntegrationStatus(),
        officers,
        managedOfficerIds,
        reassignableOfficers,
        teams,
        categories: CATEGORIES,
        integrations: { tasksApi: true, approvalsApi: false, rippleApi: false },
      }
    },

    async get(user, id) {
      const scope = scopeOf(user)
      const rows = (await pool.query(
        `SELECT ${CASE_COLUMNS}, coalesce(archiver.display_name, archiver.email) AS "archivedByName",
                coalesce(canceller.display_name, canceller.email) AS "cancelledByName"
         FROM cases c
         LEFT JOIN users archiver ON archiver.id = c.archived_by
         LEFT JOIN users canceller ON canceller.id = c.cancelled_by
         WHERE c.id = $2 AND ${scope}`,
        [user.id, id],
      )).rows
      return (await hydrate(pool, rows, { userId: user.id, userRole: user.role }))[0] ?? null
    },

    async create(user, body) {
      scopeOf(user)
      const title = text(body?.title, 'title', 200)
      if (!CATEGORIES.includes(body?.category)) throw new RuleError(400, 'invalid_input', `category must be one of ${CATEGORIES.join(', ')}.`)
      if (!URGENCIES.includes(body?.urgency)) throw new RuleError(400, 'invalid_input', `urgency must be one of ${URGENCIES.join(', ')}.`)
      const description = text(body?.description, 'description', 2000)
      const estate = text(body?.estate, 'estate', 80)
      const block = text(body?.block, 'block', 80, { optional: true })
      const location = text(body?.location, 'location', 120)
      const deadline = when(body?.deadline, 'deadline')
      const followUp = when(body?.followUpDue, 'followUpDue', { optional: true })
      const requestId = uuidOrNull(body?.requestId, 'requestId', { optional: true })
      if (!UUID.test(body?.teamId ?? '')) throw new RuleError(400, 'invalid_input', 'teamId must be a team id.')
      if (!UUID.test(body?.ownerId ?? '')) throw new RuleError(400, 'invalid_input', 'ownerId must be an officer id.')
      return transaction(async (db) => {
        const team = (await db.query(`SELECT * FROM (${CREATE_TEAMS}) x WHERE x.id = $2`, [user.id, body.teamId])).rows[0]
        if (!team) throw new RuleError(403, 'team_not_allowed', 'You can’t create cases for that team.')
        if (!team.officers.some((o) => o.id === body.ownerId)) throw new RuleError(400, 'officer_not_allowed', 'Choose an officer from that team.')
        await db.query('SELECT pg_advisory_xact_lock(727002)')
        if (requestId) {
          const existing = (await db.query(
            `SELECT ${CASE_COLUMNS}, NULL::text AS "archivedByName", NULL::text AS "cancelledByName" FROM cases c WHERE c.created_by = $1 AND c.client_request_id = $2`,
            [user.id, requestId],
          )).rows
          if (existing.length) return { ...(await hydrate(db, existing, { userId: user.id, userRole: user.role }))[0], deduplicated: true }
        }
        const year = new Date().getFullYear()
        const last = (await db.query(`SELECT max(substring(number from '^CAS-${year}-([0-9]+)$')::int) AS n FROM cases`)).rows[0].n ?? 0
        const number = `CAS-${year}-${String(last + 1).padStart(4, '0')}`
        const { id } = (await db.query(
          `INSERT INTO cases (number, team_id, owner_id, created_by, client_request_id, title, category, estate, block, location, urgency, stage, description, deadline, follow_up_due)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'open', $12, $13, $14) RETURNING id`,
          [number, team.id, body.ownerId, user.id, requestId, title, body.category, estate, block, location, body.urgency, description, deadline, followUp],
        )).rows[0]
        if (followUp) {
          await db.query(
            `INSERT INTO case_checkpoints (case_id, kind, title, due, required_for_closure, created_by) VALUES ($1, 'other', 'Follow-up', $2, false, $3)`,
            [id, followUp, user.id],
          )
        }
        await db.query(
          `INSERT INTO case_events (case_id, kind, type, title, summary, source, actor_id, actor_label)
           VALUES ($1, 'timeline', 'reported', 'Case created', $2, 'Case Action Centre', $3, $4)`,
          [id, `Created in ${team.name}.`, user.id, actorLabel(user)],
        )
        await audit(db, id, user, 'case_created', { field: 'stage', before: null, after: 'open', reason: 'Case created' })
        const rows = (await db.query(`SELECT ${CASE_COLUMNS}, NULL::text AS "archivedByName", NULL::text AS "cancelledByName" FROM cases c WHERE c.id = $1`, [id])).rows
        return (await hydrate(db, rows, { userId: user.id, userRole: user.role }))[0]
      })
    },

    update(user, id, body) {
      assertManager(user, 'Only a manager can edit case details.')
      const disallowed = ['id', 'number', 'stage', 'ownerId', 'teamId', 'archivedAt', 'fictional', 'version']
      for (const k of disallowed) {
        if (body && Object.hasOwn(body, k)) {
          throw new RuleError(400, 'restricted_field', `Cannot modify ${k} through case edit. Use the dedicated workflow action.`)
        }
      }
      const permitted = ['title', 'category', 'description', 'estate', 'block', 'location', 'urgency', 'deadline', 'followUpDue']
      const hasAny = permitted.some((k) => body && Object.hasOwn(body, k))
      if (!hasAny) throw new RuleError(400, 'invalid_input', 'Provide at least one permitted field to update.')
      if (!Number.isInteger(body?.expectedVersion) || body.expectedVersion < 1) {
        throw new RuleError(400, 'invalid_input', 'expectedVersion must be a positive integer.')
      }

      const nextTitle = Object.hasOwn(body, 'title') ? text(body.title, 'title', 200) : undefined
      if (Object.hasOwn(body, 'category') && !CATEGORIES.includes(body.category)) {
        throw new RuleError(400, 'invalid_input', `category must be one of ${CATEGORIES.join(', ')}.`)
      }
      if (Object.hasOwn(body, 'urgency') && !URGENCIES.includes(body.urgency)) {
        throw new RuleError(400, 'invalid_input', `urgency must be one of ${URGENCIES.join(', ')}.`)
      }
      const nextDescription = Object.hasOwn(body, 'description') ? text(body.description, 'description', 2000) : undefined
      const nextEstate = Object.hasOwn(body, 'estate') ? text(body.estate, 'estate', 80) : undefined
      const nextBlock = Object.hasOwn(body, 'block') ? text(body.block, 'block', 80, { optional: true }) : undefined
      const nextLocation = Object.hasOwn(body, 'location') ? text(body.location, 'location', 120) : undefined
      const nextDeadline = Object.hasOwn(body, 'deadline') ? when(body.deadline, 'deadline') : undefined
      const nextFollowUp = Object.hasOwn(body, 'followUpDue') ? when(body.followUpDue, 'followUpDue', { optional: true }) : undefined
      const reason = text(body?.reason, 'reason', 500, { optional: true })

      return change(user, id, async (db, kase) => {
        assertVersion(kase, body.expectedVersion)
        const diffs = []
        const track = (col, fieldLabel, beforeVal, afterVal, { consequential = false } = {}) => {
          if (afterVal === undefined) return
          const normBefore = beforeVal ?? null
          const normAfter = afterVal ?? null
          if (String(normBefore ?? '') === String(normAfter ?? '')) return
          diffs.push({ col, fieldLabel, beforeVal: normBefore, afterVal: normAfter, consequential })
        }

        track('title', 'Title', kase.title, nextTitle)
        track('category', 'Category', kase.category, Object.hasOwn(body, 'category') ? body.category : undefined)
        track('description', 'Description', kase.description, nextDescription)
        track('estate', 'Estate', kase.estate, nextEstate)
        track('block', 'Block', kase.block || '', nextBlock)
        track('location', 'Location', kase.unit, nextLocation)
        track('urgency', 'Urgency', kase.urgency, Object.hasOwn(body, 'urgency') ? body.urgency : undefined, { consequential: true })
        track('deadline', 'Response deadline', kase.deadline ? new Date(kase.deadline).toISOString() : null, nextDeadline, { consequential: true })
        track('follow_up_due', 'Follow-up deadline', kase.followUpDue ? new Date(kase.followUpDue).toISOString() : null, nextFollowUp, { consequential: true })

        if (!diffs.length) return
        if (diffs.some((d) => d.consequential) && !reason) {
          throw new RuleError(400, 'reason_required', 'Provide a reason when changing urgency or deadlines.')
        }

        const sets = diffs.map((d, i) => `${d.col} = $${i + 2}`)
        await db.query(`UPDATE cases SET ${sets.join(', ')} WHERE id = $1`, [kase.id, ...diffs.map((d) => d.afterVal)])

        for (const d of diffs) {
          let beforeDisplay = d.beforeVal
          let afterDisplay = d.afterVal
          if (d.col === 'urgency') {
            beforeDisplay = URGENCY_LABEL[d.beforeVal] ?? d.beforeVal
            afterDisplay = URGENCY_LABEL[d.afterVal] ?? d.afterVal
          } else if (d.col === 'deadline' || d.col === 'follow_up_due') {
            beforeDisplay = fmtAuditTime(d.beforeVal)
            afterDisplay = fmtAuditTime(d.afterVal)
          } else if (d.col === 'description') {
            beforeDisplay = d.beforeVal ? `(${d.beforeVal.length} chars)` : 'Empty'
            afterDisplay = d.afterVal ? `(${d.afterVal.length} chars)` : 'Empty'
          }
          await recordCaseHistory(db, kase.id, user, 'updated', {
            field: d.fieldLabel,
            before: String(beforeDisplay ?? 'None'),
            after: String(afterDisplay ?? 'None'),
            reason: reason || 'Case details updated',
          })
        }
        await recordAdminActivity(db, kase.id, user, 'updated')
      })
    },

    async changeAssignee(user, id, body) {
      assertManager(user, 'Team members must submit reassignment requests through Approvals & Audit.')
      const toOfficerId = uuidOrNull(body?.toOfficerId, 'toOfficerId')
      const reason = text(body?.reason, 'reason', 500)
      const updated = await change(user, id, async (db, kase) => {
        assertVersion(kase, body?.expectedVersion)
        if (toOfficerId === user.id) throw new RuleError(400, 'self_reassign_not_allowed', 'You cannot reassign a case to yourself.')
        if (toOfficerId === kase.ownerId) throw new RuleError(400, 'same_officer', 'Choose a different officer.')
        const eligible = (await db.query(TEAM_OFFICERS, [kase.teamId])).rows
        const nextOwner = eligible.find((o) => o.id === toOfficerId)
        if (!nextOwner) throw new RuleError(400, 'officer_not_allowed', 'Choose an active officer from this case’s team.')
        const prevOwner = (await db.query("SELECT coalesce(display_name, email, 'Officer') AS name FROM users WHERE id = $1", [kase.ownerId])).rows[0]
        await db.query('UPDATE cases SET owner_id = $2 WHERE id = $1', [kase.id, toOfficerId])
        await db.query(
          `INSERT INTO case_events (case_id, kind, type, title, summary, source, actor_id, actor_label)
           VALUES ($1, 'timeline', 'assigned', 'Case reassigned', $2, 'Manager assignment', $3, $4)`,
          [kase.id, `Reassigned from ${prevOwner?.name ?? 'Previous officer'} to ${nextOwner.name}.`, user.id, actorLabel(user)],
        )
        await audit(db, kase.id, user, 'assignee_changed', {
          field: 'Assigned officer',
          before: prevOwner?.name ?? 'Previous officer',
          after: nextOwner.name,
          reason,
        })
      })
      if (typeof onWhatsAppSync === 'function') {
        Promise.resolve(onWhatsAppSync({ type: 'case_reassigned', caseId: updated.id, matchStatus: 'matched' })).catch(() => {})
      }
      return updated
    },

    archive(user, id, body) {
      assertManager(user, 'Only a manager can archive cases.')
      const reason = text(body?.reason, 'reason', 500)
      return change(user, id, async (db, kase) => {
        assertVersion(kase, body?.expectedVersion)
        const check = checkArchive(kase, user.role)
        if (check.status !== 200) throw new RuleError(check.status, 'archive_refused', check.message)
        await db.query('UPDATE cases SET archived_at = now(), archived_by = $2, archive_reason = $3 WHERE id = $1', [kase.id, user.id, reason])
        await db.query(
          `INSERT INTO case_events (case_id, kind, type, title, summary, source, actor_id, actor_label)
           VALUES ($1, 'timeline', 'update', 'Case archived', 'Case archived after closure audit.', 'Case Action Centre', $2, $3)`,
          [kase.id, user.id, actorLabel(user)],
        )
        await audit(db, kase.id, user, 'archived', { field: 'Archive status', before: 'Active', after: 'Archived', reason })
      }, { allowClosed: true })
    },

    restore(user, id, body) {
      assertManager(user, 'Only a manager can restore archived cases.')
      const reason = text(body?.reason, 'reason', 500)
      return change(user, id, async (db, kase) => {
        assertVersion(kase, body?.expectedVersion)
        if (!kase.archivedAt) throw new RuleError(409, 'not_archived', 'This case is not archived.')
        await db.query('UPDATE cases SET archived_at = NULL, archived_by = NULL, archive_reason = NULL WHERE id = $1', [kase.id])
        await db.query(
          `INSERT INTO case_events (case_id, kind, type, title, summary, source, actor_id, actor_label)
           VALUES ($1, 'timeline', 'update', 'Case restored', 'Case restored from archive.', 'Case Action Centre', $2, $3)`,
          [kase.id, user.id, actorLabel(user)],
        )
        await audit(db, kase.id, user, 'restored', { field: 'Archive status', before: 'Archived', after: 'Active', reason })
      }, { allowClosed: true, allowArchived: true })
    },

    cancel(user, id, body) {
      assertManager(user, 'Only a manager can cancel or void cases.')
      const reason = text(body?.reason, 'reason', 500)
      return change(user, id, async (db, kase) => {
        assertVersion(kase, body?.expectedVersion)
        const check = checkCancel(kase, user.role)
        if (check.status !== 200) throw new RuleError(check.status, check.code || 'cancel_refused', check.message)
        const prevStage = caseStage(kase)
        await db.query(
          `UPDATE cases
           SET pre_cancel_stage = $2, stage = 'cancelled', cancelled_at = now(), cancelled_by = $3, cancel_reason = $4
           WHERE id = $1`,
          [kase.id, prevStage, user.id, reason],
        )
        await db.query(
          `INSERT INTO case_events (case_id, kind, type, title, summary, source, actor_id, actor_label)
           VALUES ($1, 'timeline', 'update', 'Case cancelled', $2, 'Case Action Centre', $3, $4)`,
          [kase.id, `Case cancelled: ${reason}`, user.id, actorLabel(user)],
        )
        await audit(db, kase.id, user, 'cancelled', { field: 'stage', before: prevStage, after: 'cancelled', reason })
      })
    },

    reinstate(user, id, body) {
      assertManager(user, 'Only a manager can reinstate cancelled cases.')
      const reason = text(body?.reason, 'reason', 500)
      return change(user, id, async (db, kase) => {
        assertVersion(kase, body?.expectedVersion)
        const check = checkReinstate(kase, user.role)
        if (check.status !== 200) throw new RuleError(check.status, check.code || 'reinstate_refused', check.message)
        let targetStage = WORKFLOW_STAGES.includes(kase.preCancelStage) && kase.preCancelStage !== 'closed'
          ? kase.preCancelStage
          : 'in_progress'
        if (activeBlockers(kase).length > 0) targetStage = 'pending_external'
        else if (targetStage === 'ready_for_closure' && closureGaps(kase).length > 0) targetStage = 'in_progress'
        await db.query(
          `UPDATE cases
           SET stage = $2, cancelled_at = NULL, cancelled_by = NULL, cancel_reason = NULL, pre_cancel_stage = NULL
           WHERE id = $1`,
          [kase.id, targetStage],
        )
        await db.query(
          `INSERT INTO case_events (case_id, kind, type, title, summary, source, actor_id, actor_label)
           VALUES ($1, 'timeline', 'update', 'Case reinstated', $2, 'Case Action Centre', $3, $4)`,
          [kase.id, `Case reinstated to ${STAGE_LABEL[targetStage] ?? targetStage}: ${reason}`, user.id, actorLabel(user)],
        )
        await audit(db, kase.id, user, 'reinstated', { field: 'stage', before: 'cancelled', after: targetStage, reason })
      }, { allowCancelled: true })
    },

    addNote(user, id, body) {
      const note = text(body?.text, 'text', 2000)
      const title = text(body?.title, 'title', 160, { optional: true }) || 'Progress note'
      const category = text(body?.category, 'category', 60, { optional: true })
      return change(user, id, async (db, kase) => {
        const ev = (await db.query(
          `INSERT INTO case_events (case_id, kind, type, title, summary, category, source, actor_id, actor_label, revision_count)
           VALUES ($1, 'timeline', 'update', $2, $3, $4, 'Manual note', $5, $6, 1) RETURNING id::text`,
          [kase.id, title, note, category, user.id, actorLabel(user)],
        )).rows[0]
        await db.query(
          `INSERT INTO case_event_revisions (event_id, revision_number, title, summary, category, edited_by, edited_by_label, edit_reason)
           VALUES ($1, 1, $2, $3, $4, $5, $6, 'Initial note')`,
          [Number(ev.id), title, note, category, user.id, actorLabel(user)],
        )
        await audit(db, kase.id, user, 'note_added', { after: `event ${ev.id}` })
      }, { allowClosed: true })
    },

    updateNote(user, id, eventId, body) {
      if (!/^\d+$/.test(String(eventId ?? ''))) throw new RuleError(404, 'note_not_found', 'Note not found.')
      const note = text(body?.text, 'text', 2000)
      const hasTitle = Boolean(body && Object.hasOwn(body, 'title'))
      const nextTitle = hasTitle ? (text(body.title, 'title', 160, { optional: true }) || 'Progress note') : undefined
      const hasCategory = Boolean(body && Object.hasOwn(body, 'category'))
      const nextCategory = hasCategory ? text(body.category, 'category', 60, { optional: true }) : undefined
      const reasonInput = text(body?.reason, 'reason', 500, { optional: true })
      return change(user, id, async (db, kase) => {
        const ev = kase.timeline.find((t) => String(t.id) === String(eventId))
        if (!ev || ev.source !== 'Manual note') throw new RuleError(404, 'note_not_found', 'Editable case note not found.')
        if (ev.withdrawnAt) throw new RuleError(409, 'note_withdrawn', 'Withdrawn notes cannot be edited.')
        const isAuthor = ev.actorId && ev.actorId === user.id
        if (user.role !== 'manager' && !isAuthor) {
          throw new RuleError(403, 'not_note_author', 'Officers can only edit notes they created.')
        }
        if ((user.role === 'manager' && !isAuthor) && !reasonInput) {
          throw new RuleError(400, 'reason_required', 'Managers must record a correction reason when editing another officer’s note.')
        }
        const editReason = reasonInput || 'Author correction'
        const revCount = (await db.query('SELECT count(*)::int AS n FROM case_event_revisions WHERE event_id = $1', [Number(ev.id)])).rows[0].n
        if (revCount === 0) {
          await db.query(
            `INSERT INTO case_event_revisions (event_id, revision_number, title, summary, category, edited_by, edited_by_label, edited_at, edit_reason)
             VALUES ($1, 1, $2, $3, $4, $5, $6, $7, 'Initial note')`,
            [Number(ev.id), ev.title || 'Progress note', ev.summary, ev.category || '', ev.actorId ?? null, ev.actor || '', ev.at],
          )
        }
        const prevRev = Math.max(1, ev.revisionCount || 1, revCount)
        const nextRev = prevRev + 1
        const finalTitle = nextTitle ?? ev.title ?? 'Progress note'
        const finalCategory = hasCategory ? nextCategory : (ev.category || '')
        await db.query(
          `INSERT INTO case_event_revisions (event_id, revision_number, title, summary, category, edited_by, edited_by_label, edit_reason)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [Number(ev.id), nextRev, finalTitle, note, finalCategory, user.id, actorLabel(user), editReason],
        )
        await db.query(
          `UPDATE case_events
           SET title = $2, summary = $3, category = $4, updated_at = now(), updated_by = $5, updated_by_label = $6,
               edit_reason = $7, revision_count = $8
           WHERE id = $1`,
          [Number(ev.id), finalTitle, note, finalCategory, user.id, actorLabel(user), editReason, nextRev],
        )
        await audit(db, kase.id, user, 'note_updated', {
          field: 'Case note', before: `Revision ${prevRev}`, after: `Revision ${nextRev}`, reason: editReason,
        })
      })
    },

    withdrawNote(user, id, eventId, body) {
      if (!/^\d+$/.test(String(eventId ?? ''))) throw new RuleError(404, 'note_not_found', 'Note not found.')
      const reason = text(body?.reason, 'reason', 500)
      return change(user, id, async (db, kase) => {
        const ev = kase.timeline.find((t) => String(t.id) === String(eventId))
        if (!ev || ev.source !== 'Manual note') throw new RuleError(404, 'note_not_found', 'Editable case note not found.')
        if (ev.withdrawnAt) throw new RuleError(409, 'already_withdrawn', 'This note is already withdrawn.')
        const isAuthor = ev.actorId && ev.actorId === user.id
        if (user.role !== 'manager' && !isAuthor) {
          throw new RuleError(403, 'not_note_author', 'Officers can only withdraw notes they created.')
        }
        await db.query(
          `UPDATE case_events
           SET withdrawn_at = now(), withdrawn_by = $2, withdrawn_by_label = $3, withdraw_reason = $4
           WHERE id = $1`,
          [Number(ev.id), user.id, actorLabel(user), reason],
        )
        await audit(db, kase.id, user, 'note_withdrawn', {
          field: 'Case note', before: 'Active note', after: 'Withdrawn', reason,
        })
      })
    },

    logCommunication(user, id, body) {
      if (!CHANNELS.includes(body?.channel)) throw new RuleError(400, 'invalid_input', `channel must be one of ${CHANNELS.join(', ')}.`)
      if (!['inbound', 'outbound'].includes(body?.direction)) throw new RuleError(400, 'invalid_input', 'direction must be inbound or outbound.')
      const party = text(body?.party, 'party', 120)
      const contactId = uuidOrNull(body?.contactId, 'contactId', { optional: true })
      const summary = text(body?.summary, 'summary', 2000)
      const outcome = text(body?.outcome, 'outcome', 80, { optional: true }) || null
      const followUpCommitment = text(body?.followUpCommitment, 'followUpCommitment', 200, { optional: true }) || null
      const followUpDue = when(body?.followUpDue, 'followUpDue', { optional: true })
      const resolveCheckpointId = uuidOrNull(body?.resolveCheckpointId, 'resolveCheckpointId', { optional: true })
      const createFollowUpCheckpoint = bool(body?.createFollowUpCheckpoint, 'createFollowUpCheckpoint', false)

      return change(user, id, async (db, kase) => {
        if (contactId) {
          const exists = (await db.query('SELECT 1 FROM case_contacts WHERE id = $1 AND case_id = $2', [contactId, kase.id])).rows[0]
          if (!exists) throw new RuleError(404, 'contact_not_found', 'Contact not found on this case.')
        }
        const ev = (await db.query(
          `INSERT INTO case_events (case_id, kind, type, summary, channel, direction, party, contact_id, outcome, follow_up_commitment, follow_up_due, actor_id, actor_label, revision_count)
           VALUES ($1, 'communication', 'communication', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 1) RETURNING id::text`,
          [kase.id, summary, body.channel, body.direction, party, contactId, outcome, followUpCommitment, followUpDue, user.id, actorLabel(user)],
        )).rows[0]
        await db.query(
          `INSERT INTO case_event_revisions (event_id, revision_number, summary, channel, direction, party, outcome, follow_up_commitment, follow_up_due, edited_by, edited_by_label, edit_reason)
           VALUES ($1, 1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'Initial communication log')`,
          [Number(ev.id), summary, body.channel, body.direction, party, outcome, followUpCommitment, followUpDue, user.id, actorLabel(user)],
        )

        if (resolveCheckpointId) {
          const cp = kase.checkpoints.find((x) => x.id === resolveCheckpointId && !x.withdrawnAt)
          if (!cp) throw new RuleError(404, 'checkpoint_not_found', 'Checkpoint not found.')
          if (cp.requiresManager && user.role !== 'manager') throw new RuleError(403, 'manager_only', 'This checkpoint requires manager sign-off.')
          if (!cp.completed) {
            await db.query(
              'UPDATE case_checkpoints SET completed = true, completed_at = now(), completed_by = $2, completion_notes = $3 WHERE id = $1',
              [cp.id, user.id, outcome || 'Confirmed via logged communication'],
            )
            await recordCaseHistory(db, kase.id, user, 'checkpoint_completed', {
              field: 'Checkpoint', before: `${cp.title} (Pending)`, after: `${cp.title} (Completed)`, reason: outcome || 'Logged communication outcome',
            })
          }
        }
        if (createFollowUpCheckpoint && followUpCommitment) {
          const nextPos = kase.checkpoints.length
          await db.query(
            `INSERT INTO case_checkpoints (case_id, kind, title, due, required_for_closure, created_by, position)
             VALUES ($1, 'resident', $2, $3, false, $4, $5)`,
            [kase.id, followUpCommitment, followUpDue, user.id, nextPos],
          )
          await recordCaseHistory(db, kase.id, user, 'checkpoint_added', {
            field: 'Checkpoint', before: null, after: followUpCommitment, reason: 'Follow-up commitment logged',
          })
        }
        await audit(db, kase.id, user, 'communication_logged', { after: `event ${ev.id}` })
      }, { allowClosed: true })
    },

    updateCommunication(user, id, eventId, body) {
      if (!/^\d+$/.test(String(eventId ?? ''))) throw new RuleError(404, 'communication_not_found', 'Communication log not found.')
      const reason = text(body?.reason, 'reason', 500)
      if (Object.hasOwn(body ?? {}, 'channel') && !CHANNELS.includes(body.channel)) {
        throw new RuleError(400, 'invalid_input', `channel must be one of ${CHANNELS.join(', ')}.`)
      }
      if (Object.hasOwn(body ?? {}, 'direction') && !['inbound', 'outbound'].includes(body.direction)) {
        throw new RuleError(400, 'invalid_input', 'direction must be inbound or outbound.')
      }
      const nextParty = Object.hasOwn(body ?? {}, 'party') ? text(body.party, 'party', 120) : undefined
      const nextSummary = Object.hasOwn(body ?? {}, 'summary') ? text(body.summary, 'summary', 2000) : undefined
      const nextOutcome = Object.hasOwn(body ?? {}, 'outcome') ? (text(body.outcome, 'outcome', 80, { optional: true }) || null) : undefined
      const nextCommitment = Object.hasOwn(body ?? {}, 'followUpCommitment')
        ? (text(body.followUpCommitment, 'followUpCommitment', 200, { optional: true }) || null)
        : undefined
      const nextDue = Object.hasOwn(body ?? {}, 'followUpDue') ? when(body.followUpDue, 'followUpDue', { optional: true }) : undefined
      return change(user, id, async (db, kase) => {
        const ev = kase.communications.find((c) => String(c.id) === String(eventId))
        if (!ev) throw new RuleError(404, 'communication_not_found', 'Communication log not found.')
        if (ev.withdrawnAt) throw new RuleError(409, 'communication_voided', 'Voided communication logs cannot be edited.')
        const isAuthor = ev.actorId && ev.actorId === user.id
        if (user.role !== 'manager' && !isAuthor) {
          throw new RuleError(403, 'not_comm_author', 'Officers can only correct communication logs they created.')
        }
        const revCount = (await db.query('SELECT count(*)::int AS n FROM case_event_revisions WHERE event_id = $1', [Number(ev.id)])).rows[0].n
        if (revCount === 0) {
          await db.query(
            `INSERT INTO case_event_revisions (event_id, revision_number, summary, channel, direction, party, outcome, follow_up_commitment, follow_up_due, edited_by, edited_by_label, edited_at, edit_reason)
             VALUES ($1, 1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'Initial communication log')`,
            [Number(ev.id), ev.summary, ev.channel, ev.direction, ev.party, ev.outcome ?? null, ev.followUpCommitment ?? null, ev.followUpDue ?? null, ev.actorId ?? null, ev.actor || '', ev.at],
          )
        }
        const prevRev = Math.max(1, ev.revisionCount || 1, revCount)
        const nextRev = prevRev + 1
        const channel = Object.hasOwn(body ?? {}, 'channel') ? body.channel : ev.channel
        const direction = Object.hasOwn(body ?? {}, 'direction') ? body.direction : ev.direction
        const party = nextParty ?? ev.party
        const summary = nextSummary ?? ev.summary
        const outcome = nextOutcome !== undefined ? nextOutcome : (ev.outcome ?? null)
        const commitment = nextCommitment !== undefined ? nextCommitment : (ev.followUpCommitment ?? null)
        const due = nextDue !== undefined ? nextDue : (ev.followUpDue ?? null)

        await db.query(
          `INSERT INTO case_event_revisions (event_id, revision_number, summary, channel, direction, party, outcome, follow_up_commitment, follow_up_due, edited_by, edited_by_label, edit_reason)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
          [Number(ev.id), nextRev, summary, channel, direction, party, outcome, commitment, due, user.id, actorLabel(user), reason],
        )
        await db.query(
          `UPDATE case_events
           SET channel = $2, direction = $3, party = $4, summary = $5, outcome = $6,
               follow_up_commitment = $7, follow_up_due = $8,
               updated_at = now(), updated_by = $9, updated_by_label = $10, edit_reason = $11, revision_count = $12
           WHERE id = $1`,
          [Number(ev.id), channel, direction, party, summary, outcome, commitment, due, user.id, actorLabel(user), reason, nextRev],
        )
        await audit(db, kase.id, user, 'communication_updated', {
          field: 'Communication log', before: `Revision ${prevRev}`, after: `Revision ${nextRev}`, reason,
        })
      })
    },

    voidCommunication(user, id, eventId, body) {
      if (!/^\d+$/.test(String(eventId ?? ''))) throw new RuleError(404, 'communication_not_found', 'Communication log not found.')
      const reason = text(body?.reason, 'reason', 500)
      return change(user, id, async (db, kase) => {
        const ev = kase.communications.find((c) => String(c.id) === String(eventId))
        if (!ev) throw new RuleError(404, 'communication_not_found', 'Communication log not found.')
        if (ev.withdrawnAt) throw new RuleError(409, 'already_voided', 'This communication log is already voided.')
        const isAuthor = ev.actorId && ev.actorId === user.id
        if (user.role !== 'manager' && !isAuthor) {
          throw new RuleError(403, 'not_comm_author', 'Officers can only void communication logs they created.')
        }
        await db.query(
          `UPDATE case_events
           SET withdrawn_at = now(), withdrawn_by = $2, withdrawn_by_label = $3, withdraw_reason = $4
           WHERE id = $1`,
          [Number(ev.id), user.id, actorLabel(user), reason],
        )
        await audit(db, kase.id, user, 'communication_voided', {
          field: 'Communication log', before: `${ev.channel} (${ev.direction})`, after: 'Voided', reason,
        })
      })
    },

    moveStage(user, id, body) {
      const target = body?.target
      const reason = text(body?.reason, 'reason', 500, { optional: true })
      if (!STAGES.includes(target)) throw new RuleError(400, 'invalid_input', `target must be one of ${STAGES.join(', ')}.`)
      return change(user, id, async (db, kase) => {
        assertVersion(kase, body?.expectedVersion)
        const check = checkTransition(kase, target, user.role)
        if (check.status !== 200) throw new RuleError(check.status, check.status === 501 ? 'not_available' : 'transition_refused', check.message)
        if (check.needsReason && !reason) throw new RuleError(400, 'reason_required', check.message)
        await db.query('UPDATE cases SET stage = $2 WHERE id = $1', [kase.id, target])
        await audit(db, kase.id, user, 'stage_changed', { field: 'stage', before: caseStage(kase), after: target, reason: reason || 'Stage moved' })
      }, { allowClosed: true, allowArchived: true })
    },

    // ---- Blockers CRUD ----
    addBlocker(user, id, body) {
      const title = text(body?.title, 'title', 200)
      const responsibleParty = text(body?.responsibleParty, 'responsibleParty', 120, { optional: true })
      const partyType = body?.partyType ?? 'internal'
      if (!PARTY_TYPES.includes(partyType)) throw new RuleError(400, 'invalid_input', `partyType must be one of ${PARTY_TYPES.join(', ')}.`)
      const due = when(body?.due, 'due', { optional: true })
      const suggestedAction = text(body?.suggestedAction, 'suggestedAction', 500, { optional: true })
      return change(user, id, async (db, kase) => {
        assertEditable(kase)
        await db.query(
          `INSERT INTO case_blockers (case_id, title, responsible_party, party_type, due, suggested_action, recorded_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [kase.id, title, responsibleParty, partyType, due, suggestedAction, user.id],
        )
        if (kase.stage === 'ready_for_closure') {
          await db.query("UPDATE cases SET stage = 'in_progress' WHERE id = $1", [kase.id])
          await recordCaseHistory(db, kase.id, user, 'stage_changed', {
            field: 'stage', before: 'ready_for_closure', after: 'in_progress', reason: 'Active blocker recorded',
          })
        }
        await audit(db, kase.id, user, 'blocker_added', {
          field: 'Blocker', before: 'None', after: `${title} (Active)`, reason: responsibleParty || partyType,
        })
      })
    },

    updateBlocker(user, id, blockerId, body) {
      if (!UUID.test(blockerId ?? '')) throw new RuleError(404, 'blocker_not_found', 'Blocker not found.')
      const hasAny = ['title', 'responsibleParty', 'partyType', 'due', 'suggestedAction'].some((k) => body && Object.hasOwn(body, k))
      if (!hasAny) throw new RuleError(400, 'invalid_input', 'Provide at least one blocker field to update.')
      const nextTitle = Object.hasOwn(body, 'title') ? text(body.title, 'title', 200) : undefined
      const nextParty = Object.hasOwn(body, 'responsibleParty') ? text(body.responsibleParty, 'responsibleParty', 120, { optional: true }) : undefined
      if (Object.hasOwn(body, 'partyType') && !PARTY_TYPES.includes(body.partyType)) {
        throw new RuleError(400, 'invalid_input', `partyType must be one of ${PARTY_TYPES.join(', ')}.`)
      }
      const nextDue = Object.hasOwn(body, 'due') ? when(body.due, 'due', { optional: true }) : undefined
      const nextAction = Object.hasOwn(body, 'suggestedAction') ? text(body.suggestedAction, 'suggestedAction', 500, { optional: true }) : undefined
      const reason = text(body?.reason, 'reason', 500, { optional: true })
      return change(user, id, async (db, kase) => {
        const b = kase.blockers.find((x) => x.id === blockerId && !x.withdrawnAt)
        if (!b) throw new RuleError(404, 'blocker_not_found', 'Blocker not found.')
        if (b.resolved) throw new RuleError(409, 'blocker_resolved', 'Resolved blockers cannot be edited.')
        const title = nextTitle ?? b.title
        const party = nextParty ?? b.responsibleParty
        const partyType = Object.hasOwn(body, 'partyType') ? body.partyType : b.partyType
        const due = Object.hasOwn(body, 'due') ? nextDue : b.due
        const suggestedAction = nextAction ?? b.suggestedAction
        await db.query(
          `UPDATE case_blockers SET title = $2, responsible_party = $3, party_type = $4, due = $5, suggested_action = $6 WHERE id = $1`,
          [b.id, title, party, partyType, due, suggestedAction],
        )
        await audit(db, kase.id, user, 'blocker_updated', {
          field: 'Blocker', before: b.title, after: title, reason: reason || 'Blocker updated',
        })
      })
    },

    resolveBlocker(user, id, blockerId, body) {
      if (!UUID.test(blockerId ?? '')) throw new RuleError(404, 'blocker_not_found', 'Blocker not found.')
      const resolutionNote = text(body?.resolutionNote, 'resolutionNote', 500)
      return change(user, id, async (db, kase) => {
        const b = kase.blockers.find((x) => x.id === blockerId && !x.withdrawnAt)
        if (!b) throw new RuleError(404, 'blocker_not_found', 'Blocker not found.')
        if (b.resolved) throw new RuleError(409, 'blocker_resolved', 'This blocker is already resolved.')
        await db.query(
          `UPDATE case_blockers SET resolved = true, resolved_at = now(), resolved_by = $2, resolution_note = $3 WHERE id = $1`,
          [b.id, user.id, resolutionNote],
        )
        await db.query(
          `INSERT INTO case_events (case_id, kind, type, title, summary, source, actor_id, actor_label)
           VALUES ($1, 'timeline', 'update', 'Blocker resolved', $2, 'Blockers', $3, $4)`,
          [kase.id, `${b.title}: ${resolutionNote}`, user.id, actorLabel(user)],
        )
        await syncStageAfterBlockerChange(db, kase, user, `Blocker resolved: ${b.title}`)
        await audit(db, kase.id, user, 'blocker_resolved', {
          field: 'Blocker', before: `${b.title} (Active)`, after: `${b.title} (Resolved)`, reason: resolutionNote,
        })
      })
    },

    withdrawBlocker(user, id, blockerId, body) {
      if (!UUID.test(blockerId ?? '')) throw new RuleError(404, 'blocker_not_found', 'Blocker not found.')
      const reason = text(body?.reason, 'reason', 500)
      return change(user, id, async (db, kase) => {
        const b = kase.blockers.find((x) => x.id === blockerId && !x.withdrawnAt)
        if (!b) throw new RuleError(404, 'blocker_not_found', 'Blocker not found.')
        if (b.resolved) throw new RuleError(409, 'blocker_resolved', 'Resolved blockers are preserved and cannot be withdrawn.')
        await db.query(
          `UPDATE case_blockers SET withdrawn_at = now(), withdrawn_by = $2, withdraw_reason = $3 WHERE id = $1`,
          [b.id, user.id, reason],
        )
        await syncStageAfterBlockerChange(db, kase, user, `Blocker withdrawn: ${b.title}`)
        await audit(db, kase.id, user, 'blocker_withdrawn', {
          field: 'Blocker', before: `${b.title} (Active)`, after: `${b.title} (Withdrawn)`, reason,
        })
      })
    },

    reopenBlocker(user, id, blockerId, body) {
      if (!UUID.test(blockerId ?? '')) throw new RuleError(404, 'blocker_not_found', 'Blocker not found.')
      const reason = text(body?.reason, 'reason', 500)
      return change(user, id, async (db, kase) => {
        const b = kase.blockers.find((x) => x.id === blockerId && !x.withdrawnAt)
        if (!b) throw new RuleError(404, 'blocker_not_found', 'Blocker not found.')
        if (!b.resolved) throw new RuleError(409, 'blocker_active', 'Only resolved blockers can be reopened.')
        await db.query(
          `UPDATE case_blockers SET resolved = false, resolved_at = NULL, resolved_by = NULL, resolution_note = '' WHERE id = $1`,
          [b.id],
        )
        if (kase.stage === 'ready_for_closure') {
          await db.query("UPDATE cases SET stage = 'in_progress' WHERE id = $1", [kase.id])
          await recordCaseHistory(db, kase.id, user, 'stage_changed', {
            field: 'stage', before: 'ready_for_closure', after: 'in_progress', reason: 'Resolved blocker reopened',
          })
        }
        await db.query(
          `INSERT INTO case_events (case_id, kind, type, title, summary, source, actor_id, actor_label)
           VALUES ($1, 'timeline', 'update', 'Blocker reopened', $2, 'Blockers', $3, $4)`,
          [kase.id, `${b.title}: ${reason}`, user.id, actorLabel(user)],
        )
        await audit(db, kase.id, user, 'blocker_reopened', {
          field: 'Blocker', before: `${b.title} (Resolved)`, after: `${b.title} (Active)`, reason,
        })
      })
    },

    reinstateBlocker(user, id, blockerId, body) {
      if (!UUID.test(blockerId ?? '')) throw new RuleError(404, 'blocker_not_found', 'Blocker not found.')
      const reason = text(body?.reason, 'reason', 500)
      return change(user, id, async (db, kase) => {
        const b = kase.blockers.find((x) => x.id === blockerId && x.withdrawnAt)
        if (!b) throw new RuleError(404, 'blocker_not_found', 'Withdrawn blocker not found.')
        await db.query(
          'UPDATE case_blockers SET withdrawn_at = NULL, withdrawn_by = NULL, withdraw_reason = NULL WHERE id = $1',
          [b.id],
        )
        if (!b.resolved && kase.stage === 'ready_for_closure') {
          await db.query("UPDATE cases SET stage = 'in_progress' WHERE id = $1", [kase.id])
          await recordCaseHistory(db, kase.id, user, 'stage_changed', {
            field: 'stage', before: 'ready_for_closure', after: 'in_progress', reason: 'Withdrawn blocker reinstated',
          })
        }
        await audit(db, kase.id, user, 'blocker_reinstated', {
          field: 'Blocker', before: `${b.title} (Withdrawn)`, after: `${b.title} (${b.resolved ? 'Resolved' : 'Active'})`, reason,
        })
      })
    },

    // ---- Checkpoints CRUD ----
    addCheckpoint(user, id, body) {
      const kind = body?.kind ?? 'other'
      if (!CHECKPOINT_KINDS.includes(kind)) throw new RuleError(400, 'invalid_input', `kind must be one of ${CHECKPOINT_KINDS.join(', ')}.`)
      const title = text(body?.title, 'title', 200)
      const responsibleParty = text(body?.responsibleParty, 'responsibleParty', 120, { optional: true })
      const due = when(body?.due, 'due', { optional: true })
      const requiredForClosure = bool(body?.requiredForClosure, 'requiredForClosure', true)
      const requiresManager = bool(body?.requiresManager, 'requiresManager', false)
      const dependsOnId = uuidOrNull(body?.dependsOnId, 'dependsOnId', { optional: true })
      return change(user, id, async (db, kase) => {
        if (dependsOnId && !activeCheckpoints(kase).some((cp) => cp.id === dependsOnId)) {
          throw new RuleError(400, 'invalid_dependency', 'Prerequisite checkpoint must belong to this case.')
        }
        const position = kase.checkpoints.length
        await db.query(
          `INSERT INTO case_checkpoints (case_id, kind, title, responsible_party, due, required_for_closure, requires_manager, depends_on_id, created_by, position)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [kase.id, kind, title, responsibleParty, due, requiredForClosure, requiresManager, dependsOnId, user.id, position],
        )
        if (requiredForClosure && kase.stage === 'ready_for_closure') {
          await db.query("UPDATE cases SET stage = 'in_progress' WHERE id = $1", [kase.id])
          await recordCaseHistory(db, kase.id, user, 'stage_changed', {
            field: 'stage', before: 'ready_for_closure', after: 'in_progress', reason: 'Mandatory checkpoint added',
          })
        }
        await audit(db, kase.id, user, 'checkpoint_added', {
          field: 'Checkpoint', before: 'None', after: title, reason: requiredForClosure ? 'Mandatory checkpoint added' : 'Checkpoint added',
        })
      })
    },

    updateCheckpoint(user, id, checkpointId, body) {
      if (!UUID.test(checkpointId ?? '')) throw new RuleError(404, 'checkpoint_not_found', 'Checkpoint not found.')
      const allowed = ['kind', 'title', 'responsibleParty', 'due', 'requiredForClosure', 'requiresManager', 'dependsOnId']
      if (!allowed.some((k) => body && Object.hasOwn(body, k))) throw new RuleError(400, 'invalid_input', 'Provide at least one checkpoint field to update.')
      if (Object.hasOwn(body, 'kind') && !CHECKPOINT_KINDS.includes(body.kind)) {
        throw new RuleError(400, 'invalid_input', `kind must be one of ${CHECKPOINT_KINDS.join(', ')}.`)
      }
      const nextTitle = Object.hasOwn(body, 'title') ? text(body.title, 'title', 200) : undefined
      const nextResponsibleParty = Object.hasOwn(body, 'responsibleParty') ? text(body.responsibleParty, 'responsibleParty', 120, { optional: true }) : undefined
      const nextDue = Object.hasOwn(body, 'due') ? when(body.due, 'due', { optional: true }) : undefined
      const nextRequired = Object.hasOwn(body, 'requiredForClosure') ? bool(body.requiredForClosure, 'requiredForClosure', true) : undefined
      const nextReqMgr = Object.hasOwn(body, 'requiresManager') ? bool(body.requiresManager, 'requiresManager', false) : undefined
      const nextDependsOn = Object.hasOwn(body, 'dependsOnId') ? uuidOrNull(body.dependsOnId, 'dependsOnId', { optional: true }) : undefined
      const reason = text(body?.reason, 'reason', 500, { optional: true })

      return change(user, id, async (db, kase) => {
        const cp = kase.checkpoints.find((x) => x.id === checkpointId && !x.withdrawnAt)
        if (!cp) throw new RuleError(404, 'checkpoint_not_found', 'Checkpoint not found.')
        if (nextRequired === false && cp.requiredForClosure && user.role !== 'manager') {
          throw new RuleError(403, 'manager_only', 'Only a manager can change a mandatory closure checkpoint to optional.')
        }
        if (nextRequired === false && cp.requiredForClosure && !reason) {
          throw new RuleError(400, 'reason_required', 'Provide a reason when making a mandatory checkpoint optional.')
        }
        if (nextReqMgr !== undefined && nextReqMgr !== cp.requiresManager && user.role !== 'manager') {
          throw new RuleError(403, 'manager_only', 'Only a manager can change manager sign-off requirements.')
        }
        if (nextDependsOn) {
          if (!activeCheckpoints(kase).some((x) => x.id === nextDependsOn)) {
            throw new RuleError(400, 'invalid_dependency', 'Prerequisite checkpoint must belong to this case.')
          }
          if (wouldCreateCheckpointCycle(kase.checkpoints, cp.id, nextDependsOn)) {
            throw new RuleError(409, 'circular_dependency', 'This prerequisite would create a circular checkpoint dependency.')
          }
        }
        const kind = Object.hasOwn(body, 'kind') ? body.kind : cp.kind
        const title = nextTitle ?? cp.title
        const responsibleParty = nextResponsibleParty !== undefined ? nextResponsibleParty : (cp.responsibleParty || '')
        const due = Object.hasOwn(body, 'due') ? nextDue : cp.due
        const requiredForClosure = nextRequired ?? cp.requiredForClosure
        const requiresManager = nextReqMgr ?? cp.requiresManager
        const dependsOnId = Object.hasOwn(body, 'dependsOnId') ? nextDependsOn : cp.dependsOnId
        await db.query(
          `UPDATE case_checkpoints SET kind = $2, title = $3, responsible_party = $4, due = $5, required_for_closure = $6, requires_manager = $7, depends_on_id = $8 WHERE id = $1`,
          [cp.id, kind, title, responsibleParty, due, requiredForClosure, requiresManager, dependsOnId],
        )
        if (!cp.completed && requiredForClosure && !cp.requiredForClosure && kase.stage === 'ready_for_closure') {
          await db.query("UPDATE cases SET stage = 'in_progress' WHERE id = $1", [kase.id])
          await recordCaseHistory(db, kase.id, user, 'stage_changed', {
            field: 'stage', before: 'ready_for_closure', after: 'in_progress', reason: 'Checkpoint marked mandatory for closure',
          })
        }
        await audit(db, kase.id, user, 'checkpoint_updated', {
          field: 'Checkpoint', before: cp.title, after: title, reason: reason || 'Checkpoint updated',
        })
      })
    },

    completeCheckpoint(user, id, checkpointId, body) {
      if (!UUID.test(checkpointId ?? '')) throw new RuleError(404, 'checkpoint_not_found', 'Checkpoint not found.')
      const completed = bool(body?.completed, 'completed', true)
      const notes = text(body?.notes, 'notes', 500, { optional: true })
      const reason = text(body?.reason, 'reason', 500, { optional: true })
      return change(user, id, async (db, kase) => {
        const cp = kase.checkpoints.find((x) => x.id === checkpointId && !x.withdrawnAt)
        if (!cp) throw new RuleError(404, 'checkpoint_not_found', 'Checkpoint not found.')
        if (cp.requiresManager && user.role !== 'manager') {
          throw new RuleError(403, 'manager_only', 'This checkpoint requires manager sign-off.')
        }
        if (completed) {
          if (cp.completed) throw new RuleError(409, 'already_completed', 'This checkpoint is already complete.')
          if (cp.dependsOnId) {
            const prereq = kase.checkpoints.find((x) => x.id === cp.dependsOnId && !x.withdrawnAt)
            if (prereq && !prereq.completed) {
              throw new RuleError(409, 'prerequisite_incomplete', `Complete prerequisite checkpoint first: ${prereq.title}.`)
            }
          }
          if ((cp.kind === 'inspection' || cp.requiresManager) && !notes) {
            throw new RuleError(400, 'notes_required', 'Record completion findings or sign-off notes for this checkpoint.')
          }
          await db.query(
            'UPDATE case_checkpoints SET completed = true, completed_at = now(), completed_by = $2, completion_notes = $3 WHERE id = $1',
            [cp.id, user.id, notes],
          )
          await db.query(
            `INSERT INTO case_events (case_id, kind, type, title, summary, source, actor_id, actor_label)
             VALUES ($1, 'timeline', $2, 'Checkpoint completed', $3, 'Checkpoints', $4, $5)`,
            [kase.id, cp.kind === 'inspection' ? 'inspection' : 'update', `${cp.title}${notes ? `: ${notes}` : ''}`, user.id, actorLabel(user)],
          )
          await audit(db, kase.id, user, 'checkpoint_completed', {
            field: 'Checkpoint', before: `${cp.title} (Pending)`, after: `${cp.title} (Completed)`, reason: notes || 'Completed',
          })
        } else {
          if (!cp.completed) throw new RuleError(409, 'not_completed', 'This checkpoint is not completed.')
          const reopenReason = reason || notes
          if (!reopenReason) throw new RuleError(400, 'reason_required', 'Provide a reason when reopening a completed checkpoint.')
          await db.query(
            "UPDATE case_checkpoints SET completed = false, completed_at = NULL, completed_by = NULL, completion_notes = '' WHERE id = $1",
            [cp.id],
          )
          if (cp.requiredForClosure && kase.stage === 'ready_for_closure') {
            await db.query("UPDATE cases SET stage = 'in_progress' WHERE id = $1", [kase.id])
            await recordCaseHistory(db, kase.id, user, 'stage_changed', {
              field: 'stage', before: 'ready_for_closure', after: 'in_progress', reason: 'Mandatory checkpoint reopened',
            })
          }
          await audit(db, kase.id, user, 'checkpoint_reopened', {
            field: 'Checkpoint', before: `${cp.title} (Completed)`, after: `${cp.title} (Pending)`, reason: reopenReason,
          })
        }
      })
    },

    withdrawCheckpoint(user, id, checkpointId, body) {
      if (!UUID.test(checkpointId ?? '')) throw new RuleError(404, 'checkpoint_not_found', 'Checkpoint not found.')
      const reason = text(body?.reason, 'reason', 500)
      return change(user, id, async (db, kase) => {
        const cp = kase.checkpoints.find((x) => x.id === checkpointId && !x.withdrawnAt)
        if (!cp) throw new RuleError(404, 'checkpoint_not_found', 'Checkpoint not found.')
        if (cp.requiredForClosure && user.role !== 'manager') {
          throw new RuleError(403, 'manager_only', 'Only a manager can withdraw a mandatory closure checkpoint.')
        }
        const dependents = activeCheckpoints(kase).filter((x) => x.dependsOnId === cp.id)
        if (dependents.length) {
          throw new RuleError(409, 'has_dependents', `Remove prerequisite link from "${dependents[0].title}" before withdrawing this checkpoint.`)
        }
        await db.query(
          'UPDATE case_checkpoints SET withdrawn_at = now(), withdrawn_by = $2, withdraw_reason = $3 WHERE id = $1',
          [cp.id, user.id, reason],
        )
        await audit(db, kase.id, user, 'checkpoint_withdrawn', {
          field: 'Checkpoint', before: cp.title, after: `${cp.title} (Withdrawn)`, reason,
        })
      })
    },

    reinstateCheckpoint(user, id, checkpointId, body) {
      if (!UUID.test(checkpointId ?? '')) throw new RuleError(404, 'checkpoint_not_found', 'Checkpoint not found.')
      const reason = text(body?.reason, 'reason', 500)
      return change(user, id, async (db, kase) => {
        const cp = kase.checkpoints.find((x) => x.id === checkpointId && x.withdrawnAt)
        if (!cp) throw new RuleError(404, 'checkpoint_not_found', 'Withdrawn checkpoint not found.')
        if ((cp.requiredForClosure || cp.requiresManager) && user.role !== 'manager') {
          throw new RuleError(403, 'manager_only', 'Only a manager can reinstate a mandatory or sign-off checkpoint.')
        }
        await db.query(
          'UPDATE case_checkpoints SET withdrawn_at = NULL, withdrawn_by = NULL, withdraw_reason = NULL WHERE id = $1',
          [cp.id],
        )
        if (!cp.completed && cp.requiredForClosure && kase.stage === 'ready_for_closure') {
          await db.query("UPDATE cases SET stage = 'in_progress' WHERE id = $1", [kase.id])
          await recordCaseHistory(db, kase.id, user, 'stage_changed', {
            field: 'stage', before: 'ready_for_closure', after: 'in_progress', reason: 'Mandatory checkpoint reinstated',
          })
        }
        await audit(db, kase.id, user, 'checkpoint_reinstated', {
          field: 'Checkpoint', before: `${cp.title} (Withdrawn)`, after: `${cp.title} (${cp.completed ? 'Completed' : 'Pending'})`, reason,
        })
      })
    },

    // ---- Evidence Attachments CRUD ----
    addEvidence(user, id, body, file = null) {
      const title = text(body?.title, 'title', 200)
      const description = text(body?.description, 'description', 1000, { optional: true })
      const type = body?.type ?? 'Document'
      if (!EVIDENCE_TYPES.includes(type)) throw new RuleError(400, 'invalid_input', `type must be one of ${EVIDENCE_TYPES.join(', ')}.`)
      const requiredForClosure = bool(body?.requiredForClosure, 'requiredForClosure', true)
      const validated = file ? validateEvidenceFile(file) : null
      if (!validated && body?.status && body.status !== 'missing') {
        throw new RuleError(400, 'file_required', 'Upload a verified attachment file; uploads cannot be simulated.')
      }

      return change(user, id, async (db, kase) => {
        const status = validated ? 'pending_review' : 'missing'
        const { id: evidenceId } = (await db.query(
          `INSERT INTO case_evidence (case_id, title, description, file_name, type, size, mime_type, size_bytes, status, required_for_closure, current_revision, uploaded_at, uploaded_by, uploaded_by_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 1, $11, $12, $13) RETURNING id`,
          [
            kase.id, title, description,
            validated?.fileName ?? null, type, validated?.sizeLabel ?? null, validated?.contentType ?? null, validated?.sizeBytes ?? null,
            status, requiredForClosure, validated ? new Date().toISOString() : null, validated ? actorLabel(user) : null, validated ? user.id : null,
          ],
        )).rows[0]
        if (validated) {
          await db.query(
            'INSERT INTO case_evidence_files (evidence_id, content_type, size_bytes, sha256, data) VALUES ($1, $2, $3, $4, $5)',
            [evidenceId, validated.contentType, validated.sizeBytes, validated.sha256, validated.data],
          )
          await db.query(
            `INSERT INTO case_evidence_revisions (evidence_id, revision_number, file_name, size_label, content_type, size_bytes, sha256, data, uploaded_by, uploaded_by_id, verification_status)
             VALUES ($1, 1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending_review')`,
            [evidenceId, validated.fileName, validated.sizeLabel, validated.contentType, validated.sizeBytes, validated.sha256, validated.data, actorLabel(user), user.id],
          )
        }
        if (requiredForClosure && kase.stage === 'ready_for_closure') {
          await db.query("UPDATE cases SET stage = 'in_progress' WHERE id = $1", [kase.id])
          await recordCaseHistory(db, kase.id, user, 'stage_changed', {
            field: 'stage', before: 'ready_for_closure', after: 'in_progress', reason: 'Mandatory evidence added',
          })
        }
        await audit(db, kase.id, user, 'evidence_added', {
          field: 'Evidence', before: 'None', after: `${title} (${validated ? 'Pending review' : 'Awaiting upload'})`,
          reason: validated ? 'Attachment uploaded' : 'Evidence requirement added',
        })
      })
    },

    uploadEvidenceFile(user, id, evidenceId, file, body = {}) {
      if (!UUID.test(evidenceId ?? '')) throw new RuleError(404, 'evidence_not_found', 'Evidence record not found.')
      const validated = validateEvidenceFile(file)
      const replaceReason = text(body?.reason, 'reason', 500, { optional: true })
      return change(user, id, async (db, kase) => {
        const ev = kase.evidence.find((x) => x.id === evidenceId && !x.withdrawnAt)
        if (!ev) throw new RuleError(404, 'evidence_not_found', 'Evidence record not found.')
        const replacingVerified = ev.status === 'verified'
        if (replacingVerified && !replaceReason) {
          throw new RuleError(400, 'reason_required', 'Provide a reason when replacing verified evidence.')
        }
        const existingRevs = (await db.query(
          'SELECT coalesce(max(revision_number), 0)::int AS max_rev FROM case_evidence_revisions WHERE evidence_id = $1',
          [ev.id],
        )).rows[0].max_rev
        if (existingRevs === 0 && ev.hasFile) {
          await db.query(
            `INSERT INTO case_evidence_revisions (
               evidence_id, revision_number, file_name, size_label, content_type, size_bytes, sha256, data,
               uploaded_by, uploaded_at, verification_status, verified_by, verified_at, rejected_by, rejected_at, rejection_reason
             )
             SELECT $1, 1, coalesce($2, 'evidence'), coalesce($3, ''), f.content_type, f.size_bytes, f.sha256, f.data,
                    $4, coalesce($5, f.created_at), $6, $7, $8, $9, $10, $11
             FROM case_evidence_files f WHERE f.evidence_id = $1
             ON CONFLICT (evidence_id, revision_number) DO NOTHING`,
            [
              ev.id, ev.fileName, ev.size, ev.uploadedBy, ev.uploadedAt,
              ['verified', 'rejected'].includes(ev.status) ? ev.status : 'pending_review',
              ev.verifiedBy, ev.verifiedAt, ev.rejectedBy, ev.rejectedAt, ev.rejectionReason,
            ],
          )
        }
        const maxRevAfterBackfill = existingRevs === 0 && ev.hasFile ? 1 : existingRevs
        const nextRev = (!ev.hasFile && maxRevAfterBackfill === 0) ? 1 : maxRevAfterBackfill + 1
        await db.query(
          `INSERT INTO case_evidence_revisions (
             evidence_id, revision_number, file_name, size_label, content_type, size_bytes, sha256, data,
             uploaded_by, uploaded_by_id, verification_status, replace_reason
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'pending_review', $11)`,
          [ev.id, nextRev, validated.fileName, validated.sizeLabel, validated.contentType, validated.sizeBytes, validated.sha256, validated.data, actorLabel(user), user.id, replaceReason],
        )
        await db.query(
          `UPDATE case_evidence
           SET file_name = $2, size = $3, mime_type = $4, size_bytes = $5, status = 'pending_review',
               current_revision = $8, uploaded_at = now(), uploaded_by = $6, uploaded_by_id = $7,
               verified_by = NULL, verified_by_id = NULL, verified_at = NULL,
               rejected_by = NULL, rejected_by_id = NULL, rejected_at = NULL, rejection_reason = NULL
           WHERE id = $1`,
          [ev.id, validated.fileName, validated.sizeLabel, validated.contentType, validated.sizeBytes, actorLabel(user), user.id, nextRev],
        )
        await db.query(
          `INSERT INTO case_evidence_files (evidence_id, content_type, size_bytes, sha256, data)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (evidence_id) DO UPDATE SET content_type = EXCLUDED.content_type, size_bytes = EXCLUDED.size_bytes, sha256 = EXCLUDED.sha256, data = EXCLUDED.data, created_at = now()`,
          [ev.id, validated.contentType, validated.sizeBytes, validated.sha256, validated.data],
        )
        if (replacingVerified && ev.requiredForClosure && kase.stage === 'ready_for_closure') {
          await db.query("UPDATE cases SET stage = 'in_progress' WHERE id = $1", [kase.id])
          await recordCaseHistory(db, kase.id, user, 'stage_changed', {
            field: 'stage', before: 'ready_for_closure', after: 'in_progress', reason: 'Verified evidence replaced and requires reverification',
          })
        }
        await audit(db, kase.id, user, replacingVerified ? 'evidence_replaced' : 'evidence_added', {
          field: 'Evidence',
          before: `${ev.title} (${ev.hasFile ? `Rev ${Math.max(1, ev.currentRevision || 1)}, ` : ''}${ev.status})`,
          after: `${ev.title} (Rev ${nextRev}, Pending review)`,
          reason: replaceReason || 'Attachment file uploaded',
        })
      })
    },

    async getEvidenceFile(user, id, evidenceId, revision = null) {
      const scope = scopeOf(user)
      if (!UUID.test(evidenceId ?? '')) return null
      if (revision !== null && revision !== undefined) {
        const revNum = Number(revision)
        if (!Number.isInteger(revNum) || revNum < 1) return null
        const revRow = (await pool.query(
          `SELECT r.file_name AS "fileName", r.content_type AS "contentType", r.size_bytes AS "sizeBytes", r.data
           FROM cases c
           JOIN case_evidence e ON e.case_id = c.id
           JOIN case_evidence_revisions r ON r.evidence_id = e.id
           WHERE c.id = $2 AND e.id = $3 AND r.revision_number = $4
             AND (e.withdrawn_at IS NULL OR $5 = 'manager')
             AND ${scope}`,
          [user.id, id, evidenceId, revNum, user.role],
        )).rows[0]
        return revRow ?? null
      }
      const row = (await pool.query(
        `SELECT e.file_name AS "fileName", f.content_type AS "contentType", f.size_bytes AS "sizeBytes", f.data
         FROM cases c
         JOIN case_evidence e ON e.case_id = c.id
         JOIN case_evidence_files f ON f.evidence_id = e.id
         WHERE c.id = $2 AND e.id = $3 AND e.withdrawn_at IS NULL AND ${scope}`,
        [user.id, id, evidenceId],
      )).rows[0]
      return row ?? null
    },

    updateEvidence(user, id, evidenceId, body) {
      if (!UUID.test(evidenceId ?? '')) throw new RuleError(404, 'evidence_not_found', 'Evidence record not found.')
      const allowed = ['title', 'description', 'type', 'requiredForClosure']
      if (!allowed.some((k) => body && Object.hasOwn(body, k))) throw new RuleError(400, 'invalid_input', 'Provide at least one evidence field to update.')
      const nextTitle = Object.hasOwn(body, 'title') ? text(body.title, 'title', 200) : undefined
      const nextDesc = Object.hasOwn(body, 'description') ? text(body.description, 'description', 1000, { optional: true }) : undefined
      if (Object.hasOwn(body, 'type') && !EVIDENCE_TYPES.includes(body.type)) {
        throw new RuleError(400, 'invalid_input', `type must be one of ${EVIDENCE_TYPES.join(', ')}.`)
      }
      const nextReq = Object.hasOwn(body, 'requiredForClosure') ? bool(body.requiredForClosure, 'requiredForClosure', true) : undefined
      const reason = text(body?.reason, 'reason', 500, { optional: true })
      return change(user, id, async (db, kase) => {
        const ev = kase.evidence.find((x) => x.id === evidenceId && !x.withdrawnAt)
        if (!ev) throw new RuleError(404, 'evidence_not_found', 'Evidence record not found.')
        if (ev.status === 'verified') {
          if (user.role !== 'manager') throw new RuleError(403, 'manager_only', 'Only a manager can amend verified evidence metadata.')
          if (!reason) throw new RuleError(400, 'reason_required', 'Provide a reason when amending verified evidence metadata.')
        }
        if (nextReq === false && ev.requiredForClosure && user.role !== 'manager') {
          throw new RuleError(403, 'manager_only', 'Only a manager can change mandatory evidence to optional.')
        }
        if (nextReq === false && ev.requiredForClosure && !reason) {
          throw new RuleError(400, 'reason_required', 'Provide a reason when making mandatory evidence optional.')
        }
        const title = nextTitle ?? ev.title
        const description = nextDesc ?? ev.description
        const type = Object.hasOwn(body, 'type') ? body.type : ev.type
        const requiredForClosure = nextReq ?? ev.requiredForClosure
        await db.query(
          'UPDATE case_evidence SET title = $2, description = $3, type = $4, required_for_closure = $5 WHERE id = $1',
          [ev.id, title, description, type, requiredForClosure],
        )
        if (!ev.requiredForClosure && requiredForClosure && ev.status !== 'verified' && kase.stage === 'ready_for_closure') {
          await db.query("UPDATE cases SET stage = 'in_progress' WHERE id = $1", [kase.id])
          await recordCaseHistory(db, kase.id, user, 'stage_changed', {
            field: 'stage', before: 'ready_for_closure', after: 'in_progress', reason: 'Unverified evidence marked mandatory',
          })
        }
        await audit(db, kase.id, user, 'evidence_updated', {
          field: 'Evidence', before: ev.title, after: title, reason: reason || 'Evidence metadata updated',
        })
      })
    },

    verifyEvidence(user, id, evidenceId, body) {
      assertManager(user, 'Only a manager can verify or reject evidence.')
      if (!UUID.test(evidenceId ?? '')) throw new RuleError(404, 'evidence_not_found', 'Evidence record not found.')
      const decision = body?.decision
      if (!['verify', 'reject'].includes(decision)) throw new RuleError(400, 'invalid_input', 'decision must be verify or reject.')
      const reason = text(body?.reason, 'reason', 500, { optional: decision === 'verify' })
      return change(user, id, async (db, kase) => {
        const ev = kase.evidence.find((x) => x.id === evidenceId && !x.withdrawnAt)
        if (!ev) throw new RuleError(404, 'evidence_not_found', 'Evidence record not found.')
        if (ev.status === 'missing' || !ev.hasFile) {
          throw new RuleError(409, 'file_missing', 'Upload an attachment file before verifying or rejecting evidence.')
        }
        const curRev = Math.max(1, ev.currentRevision || 1)
        if (decision === 'verify') {
          await db.query(
            `UPDATE case_evidence
             SET status = 'verified', verified_by = $2, verified_by_id = $3, verified_at = now(),
                 rejected_by = NULL, rejected_by_id = NULL, rejected_at = NULL, rejection_reason = NULL
             WHERE id = $1`,
            [ev.id, actorLabel(user), user.id],
          )
          await db.query(
            `UPDATE case_evidence_revisions
             SET verification_status = 'verified', verified_by = $3, verified_at = now(),
                 rejected_by = NULL, rejected_at = NULL, rejection_reason = NULL
             WHERE evidence_id = $1 AND revision_number = $2`,
            [ev.id, curRev, actorLabel(user)],
          )
          await audit(db, kase.id, user, 'evidence_verified', {
            field: 'Evidence', before: `${ev.title} (${ev.status})`, after: `${ev.title} (Verified)`, reason: reason || 'Evidence verified',
          })
        } else {
          await db.query(
            `UPDATE case_evidence
             SET status = 'rejected', rejected_by = $2, rejected_by_id = $3, rejected_at = now(), rejection_reason = $4,
                 verified_by = NULL, verified_by_id = NULL, verified_at = NULL
             WHERE id = $1`,
            [ev.id, actorLabel(user), user.id, reason],
          )
          await db.query(
            `UPDATE case_evidence_revisions
             SET verification_status = 'rejected', rejected_by = $3, rejected_at = now(), rejection_reason = $4,
                 verified_by = NULL, verified_at = NULL
             WHERE evidence_id = $1 AND revision_number = $2`,
            [ev.id, curRev, actorLabel(user), reason],
          )
          if (ev.requiredForClosure && kase.stage === 'ready_for_closure') {
            await db.query("UPDATE cases SET stage = 'in_progress' WHERE id = $1", [kase.id])
            await recordCaseHistory(db, kase.id, user, 'stage_changed', {
              field: 'stage', before: 'ready_for_closure', after: 'in_progress', reason: 'Mandatory evidence rejected',
            })
          }
          await audit(db, kase.id, user, 'evidence_rejected', {
            field: 'Evidence', before: `${ev.title} (${ev.status})`, after: `${ev.title} (Rejected)`, reason,
          })
        }
      })
    },

    withdrawEvidence(user, id, evidenceId, body) {
      if (!UUID.test(evidenceId ?? '')) throw new RuleError(404, 'evidence_not_found', 'Evidence record not found.')
      const reason = text(body?.reason, 'reason', 500)
      return change(user, id, async (db, kase) => {
        const ev = kase.evidence.find((x) => x.id === evidenceId && !x.withdrawnAt)
        if (!ev) throw new RuleError(404, 'evidence_not_found', 'Evidence record not found.')
        if ((ev.status === 'verified' || ev.requiredForClosure) && user.role !== 'manager') {
          throw new RuleError(403, 'manager_only', 'Only a manager can withdraw verified or mandatory evidence.')
        }
        await db.query(
          'UPDATE case_evidence SET withdrawn_at = now(), withdrawn_by = $2, withdraw_reason = $3 WHERE id = $1',
          [ev.id, user.id, reason],
        )
        await audit(db, kase.id, user, 'evidence_withdrawn', {
          field: 'Evidence', before: `${ev.title} (${ev.status})`, after: `${ev.title} (Withdrawn)`, reason,
        })
      })
    },

    reinstateEvidence(user, id, evidenceId, body) {
      if (!UUID.test(evidenceId ?? '')) throw new RuleError(404, 'evidence_not_found', 'Evidence record not found.')
      const reason = text(body?.reason, 'reason', 500)
      return change(user, id, async (db, kase) => {
        const ev = kase.evidence.find((x) => x.id === evidenceId && x.withdrawnAt)
        if (!ev) throw new RuleError(404, 'evidence_not_found', 'Withdrawn evidence record not found.')
        if ((ev.status === 'verified' || ev.requiredForClosure) && user.role !== 'manager') {
          throw new RuleError(403, 'manager_only', 'Only a manager can reinstate verified or mandatory evidence.')
        }
        await db.query(
          'UPDATE case_evidence SET withdrawn_at = NULL, withdrawn_by = NULL, withdraw_reason = NULL WHERE id = $1',
          [ev.id],
        )
        if (ev.requiredForClosure && ev.status !== 'verified' && kase.stage === 'ready_for_closure') {
          await db.query("UPDATE cases SET stage = 'in_progress' WHERE id = $1", [kase.id])
          await recordCaseHistory(db, kase.id, user, 'stage_changed', {
            field: 'stage', before: 'ready_for_closure', after: 'in_progress', reason: 'Mandatory unverified evidence reinstated',
          })
        }
        await audit(db, kase.id, user, 'evidence_reinstated', {
          field: 'Evidence', before: `${ev.title} (Withdrawn)`, after: `${ev.title} (${ev.status})`, reason,
        })
      })
    },

    // ---- Notifications (persistent read state) ----
    async listNotifications(user, now = new Date()) {
      scopeOf(user)
      const cases = await fetchScopedCases(pool, user, { archived: 'active' })
      const readRows = (await pool.query('SELECT notification_key FROM user_notification_reads WHERE user_id = $1', [user.id])).rows
      const readSet = new Set(readRows.map((r) => r.notification_key))
      const out = []
      const seenIds = new Set()
      const push = (item) => {
        if (seenIds.has(item.id)) return
        seenIds.add(item.id)
        out.push({ ...item, read: readSet.has(item.id) })
      }
      const sevenDaysAgo = now.getTime() - 7 * 86_400_000
      for (const c of cases) {
        if (caseStage(c) === 'closed' || caseStage(c) === 'cancelled') continue
        if (c.deadline) {
          const mins = Math.round((new Date(c.deadline) - now) / 60_000)
          if (mins < 0) {
            push({
              id: `overdue:${c.id}:${c.deadline}`, type: 'overdue', caseId: c.id, caseNumber: c.number, caseTitle: c.title,
              tab: 'timeline', key: 'notif.case.overdue', vars: { case: c.number, time: formatDuration(mins) },
              tagKey: 'notif.tag.overdue', tone: 'bad', rank: 0, at: c.deadline,
            })
          } else if (mins < 24 * 60) {
            push({
              id: `soon:${c.id}:${c.deadline}`, type: 'due_soon', caseId: c.id, caseNumber: c.number, caseTitle: c.title,
              tab: 'timeline', key: 'notif.case.dueSoon', vars: { case: c.number, time: formatDuration(mins) },
              tagKey: 'notif.tag.dueSoon', tone: 'warn', rank: 2, at: c.deadline,
            })
          }
        }
        const assignHist = c.history.filter((h) => h.action === 'assignee_changed').at(-1)
        const assignAt = assignHist?.at ?? c.createdAt
        if (c.ownerId === user.id && assignAt && new Date(assignAt).getTime() >= sevenDaysAgo) {
          push({
            id: `assigned:${c.id}:${assignHist?.id ?? c.createdAt}`, type: 'assigned', caseId: c.id, caseNumber: c.number, caseTitle: c.title,
            tab: 'timeline', key: 'notif.case.assigned', vars: { case: c.number },
            tagKey: 'notif.tag.assigned', tone: 'info', rank: 3, at: assignAt,
          })
        }
        for (const b of activeBlockers(c)) {
          push({
            id: `blocker:${b.id}:${b.recordedAt}`, type: 'blocker', caseId: c.id, caseNumber: c.number, caseTitle: c.title,
            tab: 'blockers', key: 'notif.case.blocker', vars: { case: c.number, what: b.title },
            tagKey: 'notif.tag.blocker', tone: 'warn', rank: 2, at: b.recordedAt,
          })
        }
        for (const cp of activeCheckpoints(c)) {
          if (cp.completed) continue
          const isOverdue = cp.due && new Date(cp.due) < now
          if (isOverdue) {
            push({
              id: `cp-overdue:${cp.id}:${cp.due}`, type: 'overdue_followup', caseId: c.id, caseNumber: c.number, caseTitle: c.title,
              tab: cp.kind === 'resident' ? 'comms' : 'closure', key: 'notif.case.critical', vars: { case: c.number, what: cp.title },
              tagKey: 'notif.tag.critical', tone: 'bad', rank: 1, at: cp.due,
            })
          } else if (cp.requiredForClosure) {
            push({
              id: `cp:${cp.id}:${cp.due || 'open'}`, type: 'checkpoint', caseId: c.id, caseNumber: c.number, caseTitle: c.title,
              tab: 'closure', key: 'notif.case.checkpoint', vars: { case: c.number, what: cp.title },
              tagKey: 'notif.tag.checkpoint', tone: 'info', rank: 4, at: cp.due || c.updatedAt,
            })
          }
        }
        for (const e of activeEvidence(c)) {
          if (e.requiredForClosure && (e.status === 'missing' || e.status === 'rejected')) {
            push({
              id: `ev:${e.id}:${e.status}`, type: 'missing_evidence', caseId: c.id, caseNumber: c.number, caseTitle: c.title,
              tab: 'evidence', key: 'notif.case.evidence', vars: { case: c.number, what: e.title },
              tagKey: 'notif.tag.evidence', tone: 'warn', rank: 3, at: c.updatedAt,
            })
          }
        }
      }

      // Privacy-safe WhatsApp operational notifications (never include message bodies or phone numbers).
      const scopeSql = scopeOf(user)
      const waAlerts = (await pool.query(
        `SELECT m.id, m.case_id AS "caseId", c.number AS "caseNumber", c.title AS "caseTitle",
                m.direction, m.status, m.created_at AS at, coalesce(cc.contact_type, 'resident') AS "contactType"
         FROM case_whatsapp_messages m
         JOIN cases c ON c.id = m.case_id
         LEFT JOIN case_contacts cc ON cc.id = m.contact_id
         WHERE ${scopeSql} AND c.archived_at IS NULL AND c.cancelled_at IS NULL AND c.stage <> 'cancelled'
           AND (
             (m.direction = 'inbound' AND m.match_status = 'matched' AND NOT EXISTS (
               SELECT 1 FROM case_whatsapp_message_reads r WHERE r.message_id = m.id AND r.user_id = $1
             ))
             OR (
               m.direction = 'outbound' AND m.match_status = 'matched' AND m.status IN ('failed', 'delivery_unknown')
               AND NOT EXISTS (
                 SELECT 1 FROM case_whatsapp_messages r
                 WHERE r.retry_of_message_id = m.id AND r.status IN ('sending', 'accepted', 'sent', 'delivered', 'read')
               )
               AND NOT EXISTS (
                 SELECT 1 FROM case_whatsapp_messages newer
                 WHERE newer.case_id = m.case_id AND newer.contact_id = m.contact_id
                   AND newer.match_status = 'matched' AND newer.created_at > m.created_at
                   AND (newer.direction = 'inbound' OR (newer.direction = 'outbound' AND newer.status IN ('accepted', 'sent', 'delivered', 'read')))
               )
             )
           )
         ORDER BY m.created_at DESC
         LIMIT 20`,
        [user.id],
      )).rows
      for (const w of waAlerts) {
        if (w.direction === 'outbound') {
          push({
            id: `wa-fail:${w.id}:${w.status}`, type: 'wa_failed', caseId: w.caseId, caseNumber: w.caseNumber, caseTitle: w.caseTitle,
            tab: 'comms', key: 'notif.case.waFailed', vars: { case: w.caseNumber, who: w.contactType },
            tagKey: 'notif.tag.waFailed', tone: 'bad', rank: 1, at: w.at,
          })
        } else {
          push({
            id: `wa-in:${w.id}`, type: 'wa_inbound', caseId: w.caseId, caseNumber: w.caseNumber, caseTitle: w.caseTitle,
            tab: 'comms', key: 'notif.case.waInbound', vars: { case: w.caseNumber, who: w.contactType },
            tagKey: 'notif.tag.waInbound', tone: 'warn', rank: 2, at: w.at,
          })
        }
      }

      const unmatchedRows = (await pool.query(
        `SELECT DISTINCT ON (m.id) m.id, c.id AS "caseId", c.number AS "caseNumber", c.title AS "caseTitle", m.created_at AS at
         FROM case_whatsapp_messages m
         JOIN LATERAL unnest(m.candidate_case_ids) cid ON true
         JOIN cases c ON c.id = cid
         WHERE m.match_status = 'unmatched' AND ${scopeSql} AND c.archived_at IS NULL AND c.cancelled_at IS NULL AND c.stage <> 'cancelled'
         ORDER BY m.id, c.deadline NULLS LAST
         LIMIT 5`,
        [user.id],
      )).rows
      for (const u of unmatchedRows) {
        push({
          id: `wa-unmatched:${u.id}`, type: 'wa_unmatched', caseId: u.caseId, caseNumber: u.caseNumber, caseTitle: u.caseTitle,
          tab: 'comms', key: 'notif.case.waUnmatched', vars: { case: u.caseNumber },
          tagKey: 'notif.tag.waUnmatched', tone: 'warn', rank: 1, at: u.at,
        })
      }

      const items = out.sort((a, b) => a.rank - b.rank || new Date(a.at ?? 0) - new Date(b.at ?? 0)).slice(0, 25)
      return { items, unreadCount: items.filter((n) => !n.read).length }
    },

    async markNotificationsRead(user, ids) {
      scopeOf(user)
      if (!Array.isArray(ids) || !ids.length || ids.length > 100) {
        throw new RuleError(400, 'invalid_input', 'ids must contain 1 to 100 notification keys.')
      }
      const clean = ids.map((id) => text(id, 'notification id', 200))
      await pool.query(
        `INSERT INTO user_notification_reads (user_id, notification_key)
         SELECT $1, k FROM unnest($2::text[]) AS k
         ON CONFLICT (user_id, notification_key) DO NOTHING`,
        [user.id, clean],
      )
      return { readIds: clean }
    },

    // ---- Privacy-safe structured brief data for Groq / deterministic fallback ----
    async getBriefInput(user, id) {
      const kase = await this.get(user, id)
      if (!kase) return null
      const now = new Date()
      const blockers = activeBlockers(kase)
      const checkpoints = activeCheckpoints(kase)
      const evidence = activeEvidence(kase)
      const gaps = closureGaps(kase)
      const stage = caseStage(kase)
      const doneCheckpoints = checkpoints.filter((cp) => cp.completed)
      const openCheckpoints = checkpoints.filter((cp) => !cp.completed)
      const overdueCheckpoints = openCheckpoints.filter((cp) => cp.due && new Date(cp.due) < now)
      const mandatoryOpenCheckpoints = openCheckpoints.filter((cp) => cp.requiredForClosure)
      const overdueBlockers = blockers.filter((b) => b.due && new Date(b.due) < now)
      const verifiedEvidence = evidence.filter((e) => e.status === 'verified')
      const missingEvidence = evidence.filter((e) => e.status === 'missing')
      const pendingEvidence = evidence.filter((e) => e.status === 'pending_review')
      const rejectedEvidence = evidence.filter((e) => e.status === 'rejected')
      const mandatoryUnverifiedEvidence = evidence.filter((e) => e.requiredForClosure && e.status !== 'verified')
      const hoursToDeadline = kase.deadline ? Math.round((new Date(kase.deadline) - now) / 3_600_000) : null
      const deadlineStatus = !kase.deadline
        ? 'none'
        : new Date(kase.deadline) < now
          ? 'overdue'
          : (new Date(kase.deadline) - now) < 86_400_000
            ? 'due_within_24h'
            : 'on_track'
      const followUpStatus = !kase.followUpDue
        ? 'none'
        : new Date(kase.followUpDue) < now
          ? 'overdue'
          : (new Date(kase.followUpDue) - now) < 86_400_000
            ? 'due_within_24h'
            : 'on_track'

      const timelineEvents = kase.timeline.filter((t) => !t.withdrawnAt)
      const commEvents = kase.communications.filter((c) => !c.withdrawnAt)
      const inactiveStage = stage === 'closed' || stage === 'cancelled'
      const facts = [
        `Case ${kase.number} is in stage ${STAGE_LABEL[stage] ?? stage} with ${URGENCY_LABEL[kase.urgency] ?? kase.urgency} urgency.`,
        `Deadline status: ${deadlineStatus}.`,
        `${doneCheckpoints.length} of ${checkpoints.length} active checkpoints completed.`,
        `${verifiedEvidence.length} evidence items verified, ${pendingEvidence.length} awaiting review, ${missingEvidence.length} missing, ${rejectedEvidence.length} rejected.`,
        `${blockers.length} active blocker(s) recorded.`,
        `${timelineEvents.length} timeline entry/entries and ${commEvents.length} logged communication(s).`,
      ]
      const calculatedFindings = []
      if (deadlineStatus === 'overdue') calculatedFindings.push('Response deadline has passed.')
      else if (deadlineStatus === 'due_within_24h') calculatedFindings.push('Response deadline is within 24 hours.')
      if (blockers.length) calculatedFindings.push(`${blockers.length} active blocker(s) hold this case in Blocked.`)
      for (const g of gaps) calculatedFindings.push(`Closure gap: ${g}`)

      const missingInfo = [
        ...missingEvidence.map((e) => `Missing evidence: ${e.title}`),
        ...rejectedEvidence.map((e) => `Rejected evidence requiring replacement: ${e.title}`),
        ...openCheckpoints.filter((cp) => !cp.due).map((cp) => `No deadline set for checkpoint: ${cp.title}`),
        ...(kase.followUpDue ? [] : ['No follow-up deadline recorded on case.']),
      ]

      const deterministicPriority = stage === 'cancelled'
        ? { level: 'low', rationale: 'Case is cancelled; historical records remain preserved for audit traceability.' }
        : stage === 'closed'
          ? { level: 'low', rationale: 'Case is already Closed & Audited; records remain preserved for audit traceability.' }
          : (deadlineStatus === 'overdue' || kase.urgency === 'critical' || overdueBlockers.length > 0)
            ? {
              level: 'immediate',
              rationale: `${deadlineStatus === 'overdue' ? 'SLA response deadline has passed' : `Urgency is ${URGENCY_LABEL[kase.urgency] ?? kase.urgency}`}${overdueBlockers.length ? ' and an active blocker is overdue' : ''}.`,
            }
            : (deadlineStatus === 'due_within_24h' || kase.urgency === 'high' || blockers.length > 0)
              ? {
                level: 'high',
                rationale: `${blockers.length ? `${blockers.length} active blocker(s)` : 'Elevated urgency/SLA window'} and ${gaps.length} closure prerequisite(s) require active follow-up.`,
              }
              : { level: 'moderate', rationale: `Case is progressing on schedule with ${gaps.length} open item(s) before closure.` }

      const deterministicRisks = []
      if (!inactiveStage) {
        if (deadlineStatus === 'overdue') deterministicRisks.push(`Response SLA breached (${Math.abs(hoursToDeadline ?? 0)}h overdue) — escalation risk without documented action.`)
        else if (deadlineStatus === 'due_within_24h') deterministicRisks.push(`Response SLA cutoff is within ${Math.max(1, hoursToDeadline ?? 1)}h.`)
        if (blockers.length) deterministicRisks.push(`${blockers.length} unresolved blocker(s) prevent advancing beyond Blocked stage.`)
        if (mandatoryUnverifiedEvidence.length) deterministicRisks.push(`${mandatoryUnverifiedEvidence.length} mandatory evidence item(s) still missing, rejected, or unverified before closure.`)
        if (overdueCheckpoints.length) deterministicRisks.push(`${overdueCheckpoints.length} open checkpoint(s) are past their target deadline.`)
      }

      const recommendations = []
      if (!inactiveStage) {
        if (deadlineStatus === 'overdue') {
          recommendations.push({
            action: `Escalate overdue response for ${kase.number}`,
            why: `Response SLA passed (${fmtAuditTime(kase.deadline)}); immediate officer update or supervisor escalation is needed.`,
            basedOn: `Response due ${fmtAuditTime(kase.deadline)} · Urgency: ${URGENCY_LABEL[kase.urgency] ?? kase.urgency}`,
            impact: 'Brings overdue case back under active management and audit control.',
            priority: 'critical',
            tab: 'timeline',
            source: 'rule',
          })
        } else if (deadlineStatus === 'due_within_24h') {
          recommendations.push({
            action: 'Complete urgent response before 24h SLA deadline',
            why: `Deadline approaches (${fmtAuditTime(kase.deadline)}) with work still in ${STAGE_LABEL[stage] ?? stage}.`,
            basedOn: `Response due ${fmtAuditTime(kase.deadline)}`,
            impact: 'Prevents SLA breach notification.',
            priority: 'high',
            tab: 'timeline',
            source: 'rule',
          })
        }
        for (const b of blockers) {
          recommendations.push({
            action: `Follow up with ${b.responsibleParty || b.partyType || 'responsible party'} to clear blocker: ${b.title}`,
            why: b.due && new Date(b.due) < now ? 'Blocker expected resolution date has passed.' : 'Active blocker keeps the case held in Blocked stage.',
            basedOn: `Blocker (${b.partyType || 'internal'}) · ${b.responsibleParty || 'Party recorded'}`,
            impact: 'Unlocks workflow transition to In Progress / Closure Ready.',
            priority: b.due && new Date(b.due) < now ? 'critical' : 'high',
            tab: 'blockers',
            source: 'rule',
          })
        }
        for (const e of [...missingEvidence, ...rejectedEvidence]) {
          recommendations.push({
            action: `Upload valid attachment for ${e.status === 'rejected' ? 'rejected' : 'missing'} evidence: ${e.title}`,
            why: e.status === 'rejected' ? 'Previous submission was rejected and must be replaced.' : 'Required file slot has no uploaded evidence yet.',
            basedOn: `${e.type || 'Evidence'} · ${e.requiredForClosure ? 'Mandatory for closure' : 'Supporting item'}`,
            impact: e.requiredForClosure ? 'Clears mandatory closure evidence gate.' : 'Strengthens audit record.',
            priority: e.requiredForClosure ? 'high' : 'normal',
            tab: 'evidence',
            source: 'rule',
          })
        }
        for (const e of pendingEvidence) {
          recommendations.push({
            action: `Verify pending evidence upload: ${e.title}`,
            why: 'Uploaded file awaits verification sign-off before closure readiness turns green.',
            basedOn: `${e.fileName || e.type || 'Evidence'} · Status: pending review`,
            impact: 'Marks mandatory evidence verified for Closure Ready.',
            priority: e.requiredForClosure ? 'high' : 'normal',
            tab: 'evidence',
            source: 'rule',
          })
        }
        for (const cp of openCheckpoints) {
          recommendations.push({
            action: `Complete ${cp.requiredForClosure ? 'mandatory ' : ''}checkpoint: ${cp.title}`,
            why: cp.due && new Date(cp.due) < now ? 'Checkpoint deadline has passed without completion notes.' : 'Open operational step remains incomplete.',
            basedOn: `Checkpoint (${cp.kind || 'other'})${cp.requiredForClosure ? ' · Mandatory' : ''}${cp.requiresManager ? ' · Manager sign-off' : ''}`,
            impact: cp.requiredForClosure ? 'Satisfies mandatory closure gate.' : 'Updates task progress timeline.',
            priority: cp.requiredForClosure || (cp.due && new Date(cp.due) < now) ? 'high' : 'normal',
            tab: 'closure',
            source: 'rule',
          })
        }
        if (!recommendations.length && stage === 'ready_for_closure') {
          recommendations.push({
            action: 'Complete Closure & Audited manager sign-off',
            why: 'All blockers, checkpoints, and evidence prerequisites are satisfied.',
            basedOn: `${doneCheckpoints.length} completed checkpoint(s) · ${verifiedEvidence.length} verified evidence`,
            impact: 'Finalises audit trail and closes the case cleanly.',
            priority: 'high',
            tab: 'closure',
            source: 'rule',
          })
        }
        if (!recommendations.length) {
          recommendations.push({
            action: 'Review timeline updates and confirm next operational step',
            why: 'No automated bottlenecks flagged; confirm inspection or communication progress.',
            basedOn: `${timelineEvents.length} timeline event(s) · ${commEvents.length} communication log(s)`,
            impact: 'Maintains SLA visibility until Closure Ready.',
            priority: 'normal',
            tab: 'timeline',
            source: 'rule',
          })
        }
      }

      const summaryParts = [
        `Case ${kase.number} (${kase.category || 'General'}) is currently ${STAGE_LABEL[stage] ?? stage} with ${URGENCY_LABEL[kase.urgency] ?? kase.urgency} urgency`,
      ]
      if (stage === 'cancelled') summaryParts[0] += ' (cancelled; historical audit records preserved).'
      else if (deadlineStatus === 'overdue') summaryParts[0] += ' and has passed its response deadline.'
      else if (deadlineStatus === 'due_within_24h') summaryParts[0] += ' and is due within 24 hours.'
      else summaryParts[0] += '.'
      if (blockers.length) summaryParts.push(`Blocked on ${blockers.length} item(s): ${blockers.map((b) => b.title).join('; ')}.`)
      if (pendingEvidence.length || missingEvidence.length || rejectedEvidence.length) {
        summaryParts.push(`Evidence attention needed: ${pendingEvidence.length} awaiting verification, ${missingEvidence.length} missing, ${rejectedEvidence.length} rejected.`)
      }
      if (openCheckpoints.length) {
        summaryParts.push(`${openCheckpoints.length} of ${checkpoints.length} checkpoints remain open.`)
      } else if (gaps.length === 0 && !inactiveStage) {
        summaryParts.push('All closure prerequisites are currently satisfied.')
      }
      const deterministicSummary = summaryParts.join(' ')

      // Strictly privacy-safe metadata sent to Groq: zero resident names, unit/block, descriptions, notes, or filenames.
      const sanitizedForAi = {
        caseNumber: kase.number,
        category: redact(kase.category || 'General'),
        stage: STAGE_LABEL[stage] ?? stage,
        stageCode: stage,
        urgency: URGENCY_LABEL[kase.urgency] ?? kase.urgency,
        deadlineStatus,
        hoursToDeadline,
        followUpStatus,
        archived: Boolean(kase.archivedAt),
        cancelled: Boolean(kase.cancelledAt),
        pendingApprovalType: kase.pendingRequest?.type ?? null,
        counts: {
          activeBlockers: blockers.length,
          overdueBlockers: overdueBlockers.length,
          checkpointsDone: doneCheckpoints.length,
          checkpointsOpen: openCheckpoints.length,
          mandatoryCheckpointsOpen: mandatoryOpenCheckpoints.length,
          overdueCheckpoints: overdueCheckpoints.length,
          evidenceVerified: verifiedEvidence.length,
          evidencePendingReview: pendingEvidence.length,
          evidenceMissing: missingEvidence.length,
          evidenceRejected: rejectedEvidence.length,
          mandatoryEvidenceUnverified: mandatoryUnverifiedEvidence.length,
          timelineEvents: timelineEvents.length,
          communications: commEvents.length,
          closureGaps: gaps.length,
        },
        blockerProfiles: blockers.slice(0, 8).map((b, i) => ({
          slot: i + 1,
          partyType: b.partyType || 'internal',
          overdue: Boolean(b.due && new Date(b.due) < now),
        })),
        openCheckpointProfiles: openCheckpoints.slice(0, 8).map((cp, i) => ({
          slot: i + 1,
          kind: cp.kind || 'other',
          requiredForClosure: Boolean(cp.requiredForClosure),
          requiresManager: Boolean(cp.requiresManager),
          overdue: Boolean(cp.due && new Date(cp.due) < now),
          waitingOnPrerequisite: Boolean(cp.dependsOnId && checkpoints.some((p) => p.id === cp.dependsOnId && !p.completed)),
        })),
        evidenceGaps: [...missingEvidence, ...rejectedEvidence, ...pendingEvidence].slice(0, 8).map((e, i) => ({
          slot: i + 1,
          status: e.status,
          type: redact(e.type || 'Document'),
          requiredForClosure: Boolean(e.requiredForClosure),
        })),
        gapCategories: [
          ...(deadlineStatus === 'overdue' ? ['sla_overdue'] : []),
          ...(deadlineStatus === 'due_within_24h' ? ['sla_due_soon'] : []),
          ...(followUpStatus === 'overdue' ? ['follow_up_overdue'] : []),
          ...(blockers.length ? ['active_blockers'] : []),
          ...(overdueBlockers.length ? ['blocker_overdue'] : []),
          ...(missingEvidence.length ? ['missing_required_evidence'] : []),
          ...(rejectedEvidence.length ? ['rejected_evidence'] : []),
          ...(pendingEvidence.length ? ['unverified_evidence'] : []),
          ...(mandatoryOpenCheckpoints.length ? ['incomplete_mandatory_checkpoints'] : []),
          ...(overdueCheckpoints.length ? ['checkpoint_overdue'] : []),
          ...(kase.pendingRequest?.type === 'closure' ? ['pending_closure_approval'] : []),
          ...(kase.pendingRequest?.type === 'reassign' ? ['pending_reassignment_approval'] : []),
        ],
      }

      return {
        caseId: kase.id,
        caseNumber: kase.number,
        stage,
        deterministicSummary,
        deterministicPriority,
        deterministicRisks,
        recordedFacts: facts,
        calculatedFindings,
        missingInfo,
        recommendations,
        sanitizedForAi,
      }
    },

    async filterScopedCaseIds(user, caseIds = []) {
      const cleanIds = [...new Set((Array.isArray(caseIds) ? caseIds : []).filter((id) => UUID.test(String(id || ''))))]
      if (!cleanIds.length || !user?.id) return []
      const scope = scopeOf(user)
      const rows = (await pool.query(
        `SELECT c.id FROM cases c WHERE c.id = ANY($2::uuid[]) AND ${scope}`,
        [user.id, cleanIds],
      )).rows
      return rows.map((r) => r.id)
    },

    getWhatsAppOrgSettings({ whatsappSync = null } = {}) {
      return getWhatsAppIntegrationStatus({ whatsappSync })
    },

    async updateWhatsAppOrgSettings(user, body = {}, { whatsappSync = null } = {}) {
      if (user?.role !== 'admin' || user?.status !== 'active') {
        throw new RuleError(403, 'forbidden', 'Only active administrators can update organisation WhatsApp settings.')
      }
      const businessDisplayName = text(body?.businessDisplayName, 'businessDisplayName', 120)
      let displayPhoneNumber = null
      if (body?.displayPhoneNumber !== undefined && body?.displayPhoneNumber !== null && String(body.displayPhoneNumber).trim() !== '') {
        const raw = String(body.displayPhoneNumber).trim()
        displayPhoneNumber = normalizeOrgDisplayPhone(raw)
        if (!displayPhoneNumber) {
          throw new RuleError(400, 'invalid_phone', 'displayPhoneNumber must use international E.164 format (e.g. +65 8026 2125).')
        }
      }
      const aiDraftingEnabled = body?.aiDraftingEnabled !== undefined ? bool(body.aiDraftingEnabled, 'aiDraftingEnabled') : true
      const allowCustomerRepliesOnly = body?.allowCustomerRepliesOnly !== undefined ? bool(body.allowCustomerRepliesOnly, 'allowCustomerRepliesOnly') : true

      await transaction(async (db) => {
        await db.query(
          `INSERT INTO whatsapp_org_settings (id, display_phone_number, business_display_name, ai_drafting_enabled, allow_customer_replies_only, updated_by, updated_at)
           VALUES ('default', $1, $2, $3, $4, $5, now())
           ON CONFLICT (id) DO UPDATE
           SET display_phone_number = EXCLUDED.display_phone_number,
               business_display_name = EXCLUDED.business_display_name,
               ai_drafting_enabled = EXCLUDED.ai_drafting_enabled,
               allow_customer_replies_only = EXCLUDED.allow_customer_replies_only,
               updated_by = EXCLUDED.updated_by,
               updated_at = now()`,
          [displayPhoneNumber, businessDisplayName, aiDraftingEnabled, allowCustomerRepliesOnly, user.id],
        )
        await db.query(
          'INSERT INTO activity (actor_id, action, details) VALUES ($1, $2, $3)',
          [user.id, 'whatsapp_settings_updated', { aiDraftingEnabled, allowCustomerRepliesOnly, hasDisplayPhone: Boolean(displayPhoneNumber) }],
        )
      })
      return getWhatsAppIntegrationStatus({ whatsappSync })
    },

    async verifyWhatsAppConnection(user, { whatsappSync = null } = {}) {
      if (user?.role !== 'admin' || user?.status !== 'active') {
        throw new RuleError(403, 'forbidden', 'Only active administrators can run WhatsApp connection verification.')
      }
      const check = whatsapp?.verifyConnection
        ? await whatsapp.verifyConnection()
        : { ok: false, code: 'whatsapp_not_configured', message: 'WhatsApp service is unavailable.', verifiedAt: new Date().toISOString() }

      await transaction(async (db) => {
        await db.query(
          `INSERT INTO whatsapp_org_settings (id, display_phone_number, last_verified_at, last_verify_ok, last_verify_error, updated_by, updated_at)
           VALUES ('default', $1, $2::timestamptz, $3, $4, $5, now())
           ON CONFLICT (id) DO UPDATE
           SET display_phone_number = COALESCE(EXCLUDED.display_phone_number, whatsapp_org_settings.display_phone_number),
               last_verified_at = EXCLUDED.last_verified_at,
               last_verify_ok = EXCLUDED.last_verify_ok,
               last_verify_error = EXCLUDED.last_verify_error,
               updated_by = EXCLUDED.updated_by,
               updated_at = now()`,
          [check.displayPhoneNumber || null, check.verifiedAt || new Date().toISOString(), Boolean(check.ok), check.ok ? null : sanitizeMetaDetail(check.message || ''), user.id],
        )
        await db.query(
          'INSERT INTO activity (actor_id, action, details) VALUES ($1, $2, $3)',
          [user.id, 'whatsapp_connection_checked', { ok: Boolean(check.ok), code: check.code || null }],
        )
      })
      const status = await getWhatsAppIntegrationStatus({ whatsappSync })
      return { check, status }
    },

    ...comms,
  }
}

export { URGENCIES }
