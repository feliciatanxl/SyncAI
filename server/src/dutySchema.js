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
ALTER TABLE duty_assignment_history ADD COLUMN IF NOT EXISTS details JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE duties
  ADD COLUMN IF NOT EXISTS sla_due TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS manual_priority TEXT CHECK (manual_priority IN ('Critical', 'High', 'Medium', 'Low')),
  ADD COLUMN IF NOT EXISTS requires_focus BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS field_visit BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS travel_minutes INTEGER NOT NULL DEFAULT 0
    CHECK ((field_visit AND travel_minutes BETWEEN 1 AND 1440) OR (NOT field_visit AND travel_minutes = 0)),
  ADD COLUMN IF NOT EXISTS min_segment_minutes INTEGER
    CHECK (min_segment_minutes IS NULL OR (NOT field_visit AND min_segment_minutes BETWEEN 1 AND duration_minutes)),
  ADD COLUMN IF NOT EXISTS ai_fixture TEXT CHECK (ai_fixture IN ('corridor', 'report'));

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
ALTER TABLE schedule_drafts ADD COLUMN IF NOT EXISTS edit_revision INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS planning_exceptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  officer_id UUID NOT NULL REFERENCES users (id),
  kind TEXT NOT NULL CHECK (kind IN ('unavailable', 'hours')),
  local_date DATE NOT NULL,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL CHECK (end_at > start_at),
  revision INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS planning_exceptions_range ON planning_exceptions (officer_id, start_at, end_at);
CREATE UNIQUE INDEX IF NOT EXISTS planning_exceptions_hours_per_day ON planning_exceptions (officer_id, local_date) WHERE kind = 'hours';

CREATE TABLE IF NOT EXISTS schedule_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_id UUID NOT NULL REFERENCES schedule_drafts (id),
  assignment_id UUID NOT NULL REFERENCES duty_assignments (id),
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL CHECK (end_at > start_at),
  details JSONB NOT NULL,
  active BOOLEAN NOT NULL DEFAULT false
);
ALTER TABLE schedule_entries
  ADD COLUMN IF NOT EXISTS segment_index INTEGER NOT NULL DEFAULT 1 CHECK (segment_index BETWEEN 1 AND 1440),
  ADD COLUMN IF NOT EXISTS omitted BOOLEAN NOT NULL DEFAULT false CHECK (NOT omitted OR NOT active),
  DROP CONSTRAINT IF EXISTS schedule_entries_draft_id_assignment_id_key;
DROP INDEX IF EXISTS schedule_entries_one_active;
CREATE UNIQUE INDEX IF NOT EXISTS schedule_entries_draft_segment ON schedule_entries (draft_id, assignment_id, segment_index);
DROP INDEX IF EXISTS schedule_entries_one_active_segment;
CREATE INDEX IF NOT EXISTS schedule_entries_active_assignment ON schedule_entries (assignment_id) WHERE active;

CREATE TABLE IF NOT EXISTS duty_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id UUID NOT NULL REFERENCES duty_assignments (id),
  entry_id UUID UNIQUE REFERENCES schedule_entries (id),
  assignment_revision INTEGER NOT NULL,
  actor_id UUID NOT NULL REFERENCES users (id),
  title TEXT NOT NULL,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL CHECK (end_at > start_at),
  planned_minutes INTEGER NOT NULL CHECK (planned_minutes > 0),
  completed_minutes INTEGER NOT NULL CHECK (completed_minutes BETWEEN 0 AND planned_minutes),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS duty_progress_assignment ON duty_progress (assignment_id);
CREATE UNIQUE INDEX IF NOT EXISTS duty_progress_fixed_booking ON duty_progress (assignment_id, assignment_revision)
  WHERE entry_id IS NULL;
`
