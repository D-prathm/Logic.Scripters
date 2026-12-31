-- Migration 019: Complete Row Level Security (RLS) Hardening
-- Enables RLS and adds service-role-only policies on the remaining 14 tables
-- identified in the Phase 1 Security Audit so browser clients holding SUPABASE_ANON_KEY
-- cannot bypass backend API authorization.
-- Strictly additive & idempotent. Zero data deleted or modified.

DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'complaint_photos',
    'evidence_verifications',
    'hotspot_inspections',
    'office_holiday_history',
    'office_holidays',
    'officer_assignments',
    'offline_sync_log',
    'policy_categories',
    'policy_departments',
    'policy_fields',
    'policy_local_rules',
    'policy_validation_logs',
    'policy_versions',
    'security_audit_logs',
    'silent_citizen_reminders',
    'simulated_clock_state',
    'ticket_escalation_events',
    'ticket_policy_history'
  ] LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
         WHERE schemaname = 'public'
           AND tablename = tbl
           AND policyname = tbl || '_service_only'
      ) THEN
        EXECUTE format(
          'CREATE POLICY %I ON public.%I FOR ALL USING (current_role IN (''postgres'',''service_role'')) WITH CHECK (current_role IN (''postgres'',''service_role''))',
          tbl || '_service_only', tbl
        );
      END IF;
    END IF;
  END LOOP;
END $$;
