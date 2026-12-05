export const DUTY_SCHEMA = `
CREATE TABLE IF NOT EXISTS duties (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title               TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
  description         TEXT NOT NULL DEFAULT '',
  category            TEXT NOT NULL CHECK (category IN (
    'Inspection', 'Resident Feedback', 'Cleaning', 'Horticulture', 'Contractor', 'Maintenance', 'Admin', 'Other'
  )),
  duration_minutes    INTEGER NOT NULL CHECK (duration_minutes BETWEEN 1 AND 1440),
  deadline            TIMESTAMPTZ,
  location            TEXT NOT NULL DEFAULT '',
  share_location      BOOLEAN NOT NULL DEFAULT false,
  priority_factors    JSONB NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(priority_factors) = 'object'),
  remarks             TEXT NOT NULL DEFAULT '',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS duty_assignments (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  duty_id             UUID NOT NULL UNIQUE REFERENCES duties (id),
  team_id             UUID REFERENCES teams (id) ON DELETE SET NULL,
  officer_id          UUID NOT NULL REFERENCES users (id),
  assigned_by         UUID NOT NULL REFERENCES users (id),
  type                TEXT NOT NULL CHECK (type IN ('flexible', 'fixed')),
  start_at            TIMESTAMPTZ,
  end_at              TIMESTAMPTZ,
  cancelled_at        TIMESTAMPTZ,
  revision            INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (type = 'flexible' AND start_at IS NULL AND end_at IS NULL)
    OR (type = 'fixed' AND start_at IS NOT NULL AND end_at IS NOT NULL AND start_at < end_at)
  )
);

CREATE INDEX IF NOT EXISTS duty_assignments_team ON duty_assignments (team_id);
CREATE INDEX IF NOT EXISTS duty_assignments_officer ON duty_assignments (officer_id);
CREATE INDEX IF NOT EXISTS duty_assignments_fixed_range ON duty_assignments (start_at, end_at)
  WHERE type = 'fixed' AND cancelled_at IS NULL;

ALTER TABLE duty_assignments
  ADD COLUMN IF NOT EXISTS appointment_window TSTZRANGE
    CHECK (appointment_window IS NULL OR (
      NOT isempty(appointment_window) AND NOT lower_inf(appointment_window) AND NOT upper_inf(appointment_window)
    )),
  ADD COLUMN IF NOT EXISTS requires_outlook BOOLEAN NOT NULL DEFAULT false
    CHECK (NOT requires_outlook OR type = 'fixed');

CREATE TABLE IF NOT EXISTS schedule_preferences (
  officer_id UUID PRIMARY KEY REFERENCES users (id),
  preferences JSONB NOT NULL CHECK (jsonb_typeof(preferences) = 'object'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS duty_assignment_history (
  id                  BIGSERIAL PRIMARY KEY,
  assignment_id       UUID NOT NULL REFERENCES duty_assignments (id),
  actor_id            UUID NOT NULL REFERENCES users (id),
  officer_id          UUID NOT NULL REFERENCES users (id),
  previous_officer_id UUID REFERENCES users (id),
  action              TEXT NOT NULL CHECK (action IN ('created', 'updated', 'cancelled')),
  revision            INTEGER NOT NULL,
  changed_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (assignment_id, revision)
);

ALTER TABLE duties
  ADD COLUMN IF NOT EXISTS sla_due TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS manual_priority TEXT CHECK (manual_priority IN ('Critical', 'High', 'Medium', 'Low')),
  ADD COLUMN IF NOT EXISTS requires_focus BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS schedule_drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  officer_id UUID NOT NULL REFERENCES users (id),
  mode TEXT NOT NULL CHECK (mode IN ('day', 'week')),
  selected_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'accepted', 'discarded')),
  inputs TEXT NOT NULL,
  summary JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS schedule_drafts_one_active ON schedule_drafts (officer_id) WHERE status = 'draft';

CREATE TABLE IF NOT EXISTS schedule_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_id UUID NOT NULL REFERENCES schedule_drafts (id),
  assignment_id UUID NOT NULL REFERENCES duty_assignments (id),
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL CHECK (end_at > start_at),
  details JSONB NOT NULL,
  active BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (draft_id, assignment_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS schedule_entries_one_active ON schedule_entries (assignment_id) WHERE active;
`
