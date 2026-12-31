-- Migration 018: Extensions 04, 05, 06, and 07
-- Strictly additive & idempotent. Preserves all existing tables, users, complaints, evidence, and Extensions 01-03.
-- Reuses existing public.tickets, public.notifications, public.policy_versions, public.department_tasks,
-- public.task_dependencies, public.department_hand_offs, public.security_audit_logs, and public.audit_log.

-- ============================================================================
-- EXTENSION 04: Field Verification & Anti-Spoofing
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.evidence_verification (
  id BIGSERIAL PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
  submitted_by_user_id INTEGER REFERENCES public.users(id) ON DELETE SET NULL,
  submitted_by_staff_id TEXT,
  submitted_by_name TEXT,
  original_photo_hashes JSONB NOT NULL DEFAULT '[]'::jsonb,
  resolution_photo_hashes JSONB NOT NULL DEFAULT '[]'::jsonb,
  verdict TEXT NOT NULL CHECK (verdict IN ('GREEN', 'YELLOW', 'RED')),
  confidence NUMERIC(5,2) NOT NULL DEFAULT 50.00,
  checks_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  findings JSONB NOT NULL DEFAULT '[]'::jsonb,
  reused_from_ticket_id TEXT,
  gps_distance_meters NUMERIC(12,2),
  timestamp_status TEXT NOT NULL DEFAULT 'missing'
    CHECK (timestamp_status IN ('consistent', 'missing', 'inconsistent')),
  image_similarity_score NUMERIC(5,2),
  requires_human_review BOOLEAN NOT NULL DEFAULT FALSE,
  review_status TEXT NOT NULL DEFAULT 'not_required'
    CHECK (review_status IN ('not_required', 'pending_review', 'approved', 'rejected_resubmit')),
  reviewed_by_user_id INTEGER REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_by_name TEXT,
  review_notes TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_evidence_verif_ticket ON public.evidence_verification(ticket_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_evidence_verif_review ON public.evidence_verification(review_status, verdict);
ALTER TABLE public.evidence_verification ENABLE ROW LEVEL SECURITY;

-- Store SHA-256 fingerprint index of every uploaded photo for cross-complaint reuse detection
CREATE TABLE IF NOT EXISTS public.evidence_photo_hashes (
  id BIGSERIAL PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
  photo_kind TEXT NOT NULL CHECK (photo_kind IN ('before', 'after')),
  sha256_hash TEXT NOT NULL,
  dhash_hex TEXT,
  byte_length INTEGER,
  mime_type TEXT,
  captured_at TIMESTAMPTZ,
  gps_lat DOUBLE PRECISION,
  gps_lng DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_evidence_hashes_sha ON public.evidence_photo_hashes(sha256_hash);
CREATE INDEX IF NOT EXISTS idx_evidence_hashes_ticket ON public.evidence_photo_hashes(ticket_id);
ALTER TABLE public.evidence_photo_hashes ENABLE ROW LEVEL SECURITY;

-- Additive summary column on tickets for fast citizen/officer/admin display
ALTER TABLE public.tickets
  ADD COLUMN IF NOT EXISTS evidence_verdict TEXT,
  ADD COLUMN IF NOT EXISTS evidence_review_status TEXT;

-- ============================================================================
-- EXTENSION 05: Silent Citizens & Poor Connectivity
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.complaint_drafts (
  id BIGSERIAL PRIMARY KEY,
  client_draft_id TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  summary TEXT,
  complaint_text TEXT,
  category_id TEXT,
  category TEXT,
  ward TEXT,
  taluka TEXT DEFAULT 'Nanded',
  language TEXT DEFAULT 'en-IN',
  gps_json JSONB,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_sync', 'submitted', 'deleted')),
  submitted_ticket_id TEXT REFERENCES public.tickets(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, client_draft_id)
);

CREATE INDEX IF NOT EXISTS idx_complaint_drafts_user ON public.complaint_drafts(user_id, status, updated_at DESC);
ALTER TABLE public.complaint_drafts ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.complaint_submission_keys (
  id BIGSERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL,
  ticket_id TEXT REFERENCES public.tickets(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'completed', 'failed')),
  attempt_count INTEGER NOT NULL DEFAULT 1,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_submission_keys_ticket ON public.complaint_submission_keys(ticket_id);
ALTER TABLE public.complaint_submission_keys ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.citizen_info_requests (
  id BIGSERIAL PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
  citizen_user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  requested_by_user_id INTEGER REFERENCES public.users(id) ON DELETE SET NULL,
  requested_by_name TEXT NOT NULL,
  question TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'awaiting_citizen'
    CHECK (status IN ('awaiting_citizen', 'responded', 'urgent_human_attention')),
  citizen_response TEXT,
  reminder_count INTEGER NOT NULL DEFAULT 0,
  last_reminded_at TIMESTAMPTZ,
  urgent_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  responded_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_citizen_info_req_ticket ON public.citizen_info_requests(ticket_id, status);
CREATE INDEX IF NOT EXISTS idx_citizen_info_req_user ON public.citizen_info_requests(citizen_user_id, status);
ALTER TABLE public.citizen_info_requests ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- EXTENSION 06: Recurring Hotspots & Possible Root Causes
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.grievance_clusters (
  id BIGSERIAL PRIMARY KEY,
  cluster_key TEXT NOT NULL UNIQUE,
  cluster_type TEXT NOT NULL CHECK (cluster_type IN ('duplicate_incident', 'recurring_hotspot')),
  category TEXT NOT NULL,
  category_id TEXT,
  ward TEXT NOT NULL,
  taluka TEXT DEFAULT 'Nanded',
  department TEXT,
  center_lat DOUBLE PRECISION,
  center_lng DOUBLE PRECISION,
  radius_meters NUMERIC(10,2),
  complaint_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  complaint_count INTEGER NOT NULL DEFAULT 0,
  prior_repair_count INTEGER NOT NULL DEFAULT 0,
  first_reported_at TIMESTAMPTZ,
  last_reported_at TIMESTAMPTZ,
  span_days NUMERIC(8,2) DEFAULT 0,
  possible_root_cause TEXT,
  confidence_level NUMERIC(5,2) NOT NULL DEFAULT 50.00,
  recommended_action TEXT,
  ai_note TEXT NOT NULL DEFAULT 'AI-assisted analytical hypothesis — requires authorized officer verification.',
  review_status TEXT NOT NULL DEFAULT 'pending_review'
    CHECK (review_status IN ('pending_review', 'acknowledged', 'inspection_scheduled', 'dismissed')),
  reviewed_by_name TEXT,
  reviewed_at TIMESTAMPTZ,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_grievance_clusters_type ON public.grievance_clusters(cluster_type, review_status, last_reported_at DESC);
CREATE INDEX IF NOT EXISTS idx_grievance_clusters_ward ON public.grievance_clusters(ward, category);
ALTER TABLE public.grievance_clusters ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.grievance_hotspots (
  id BIGSERIAL PRIMARY KEY,
  cluster_id BIGINT REFERENCES public.grievance_clusters(id) ON DELETE SET NULL,
  hotspot_code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  ward TEXT NOT NULL,
  taluka TEXT DEFAULT 'Nanded',
  department TEXT,
  center_lat DOUBLE PRECISION,
  center_lng DOUBLE PRECISION,
  complaint_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  dates_summary JSONB NOT NULL DEFAULT '[]'::jsonb,
  repair_history_summary JSONB NOT NULL DEFAULT '[]'::jsonb,
  possible_root_cause TEXT NOT NULL,
  confidence_label TEXT NOT NULL CHECK (confidence_label IN ('LOW', 'MEDIUM', 'HIGH')),
  confidence_score NUMERIC(5,2) NOT NULL DEFAULT 60.00,
  recommended_preventive_action TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open_review'
    CHECK (status IN ('open_review', 'confirmed_by_officer', 'inspection_scheduled', 'resolved', 'false_positive')),
  reviewed_by_user_id INTEGER REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_by_name TEXT,
  review_note TEXT,
  reviewed_at TIMESTAMPTZ,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_grievance_hotspots_status ON public.grievance_hotspots(status, confidence_score DESC);
ALTER TABLE public.grievance_hotspots ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- EXTENSION 07: Reopening & Escalating Missed Deadlines (L1 -> L2 -> L3 -> L4)
-- ============================================================================
-- Level map: 1 = Duty Officer, 2 = Department Supervisor, 3 = Senior Officer, 4 = Human Admin Intervention
CREATE TABLE IF NOT EXISTS public.escalation_history (
  id BIGSERIAL PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
  trigger_key TEXT NOT NULL,
  trigger_type TEXT NOT NULL
    CHECK (trigger_type IN ('CITIZEN_DISPUTE', 'SLA_MISSED', 'SUPERVISOR_SLA_MISSED', 'SENIOR_SLA_MISSED', 'REOPENED', 'MANUAL_ESCALATION')),
  from_level INTEGER NOT NULL,
  to_level INTEGER NOT NULL,
  from_role_label TEXT NOT NULL,
  to_role_label TEXT NOT NULL,
  previous_officer_id TEXT,
  previous_officer_name TEXT,
  new_officer_id TEXT,
  new_officer_name TEXT,
  previous_due_at TIMESTAMPTZ,
  new_due_at TIMESTAMPTZ,
  reason TEXT NOT NULL,
  evidence_preserved_count INTEGER NOT NULL DEFAULT 0,
  human_intervention_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  simulated_clock BOOLEAN NOT NULL DEFAULT FALSE,
  actor_user_id INTEGER REFERENCES public.users(id) ON DELETE SET NULL,
  actor_name TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (ticket_id, trigger_key)
);

CREATE INDEX IF NOT EXISTS idx_escalation_history_ticket ON public.escalation_history(ticket_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_escalation_history_human ON public.escalation_history(human_intervention_flagged, created_at DESC);
ALTER TABLE public.escalation_history ENABLE ROW LEVEL SECURITY;

-- Additive column to preserve full reopen history & evidence snapshots without overwriting originals
ALTER TABLE public.tickets
  ADD COLUMN IF NOT EXISTS escalation_level INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS reopen_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS original_evidence_preserved JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Service-role-only RLS policies for new tables (anon browser cannot bypass backend API)
DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'evidence_verification',
    'evidence_photo_hashes',
    'complaint_drafts',
    'complaint_submission_keys',
    'citizen_info_requests',
    'grievance_clusters',
    'grievance_hotspots',
    'escalation_history'
  ] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = tbl AND policyname = tbl || '_service_only'
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL USING (current_role IN (''postgres'',''service_role'')) WITH CHECK (current_role IN (''postgres'',''service_role''))',
        tbl || '_service_only', tbl
      );
    END IF;
  END LOOP;
END $$;
