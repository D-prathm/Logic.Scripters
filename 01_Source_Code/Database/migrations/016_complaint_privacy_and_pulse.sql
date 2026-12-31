-- CivicSetu Migration 016: Complaint Tracking Privacy (RLS) & Neighborhood Pulse Visibility
-- Strictly additive & non-destructive.
-- Run this migration manually in Supabase SQL Editor if not using auto-migration.

-- 1. Add community visibility flag (default TRUE for ordinary civic issues; sensitive/protected cases stay hidden)
ALTER TABLE public.tickets
  ADD COLUMN IF NOT EXISTS is_public_community BOOLEAN NOT NULL DEFAULT TRUE;

-- 2. Helpful indexes for fast citizen-owned tracking & Neighborhood Pulse filtering
CREATE INDEX IF NOT EXISTS idx_tickets_reporter_user_created
  ON public.tickets (reporter_user_id, created_at DESC)
  WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_tickets_pulse_public
  ON public.tickets (ward, department, status, created_at DESC)
  WHERE archived_at IS NULL AND is_public_community = TRUE AND COALESCE(identity_protected, FALSE) = FALSE;

-- 3. Enable Row Level Security on public.tickets to block unauthorized direct Supabase client reads
ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;

-- Citizens using direct Supabase Auth sessions may SELECT ONLY their own tickets
DROP POLICY IF EXISTS tickets_citizen_select_own ON public.tickets;
CREATE POLICY tickets_citizen_select_own
  ON public.tickets
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.users u
      WHERE u.id = public.tickets.reporter_user_id
        AND u.auth_user_id = auth.uid()
    )
  );

-- Citizens may INSERT only complaints owned by their own linked public.users row
DROP POLICY IF EXISTS tickets_citizen_insert_own ON public.tickets;
CREATE POLICY tickets_citizen_insert_own
  ON public.tickets
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.users u
      WHERE u.id = public.tickets.reporter_user_id
        AND u.auth_user_id = auth.uid()
    )
  );

-- Anonymous direct Supabase clients must NEVER read tickets table directly
-- (Community Neighborhood Pulse is served ONLY through the privacy-filtered Node.js GET /api/pulse endpoint.)
DROP POLICY IF EXISTS tickets_anon_deny_all ON public.tickets;
CREATE POLICY tickets_anon_deny_all
  ON public.tickets
  FOR ALL
  TO anon
  USING (FALSE)
  WITH CHECK (FALSE);
