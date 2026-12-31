CREATE TABLE IF NOT EXISTS public.officers (
  staff_id TEXT PRIMARY KEY, name TEXT NOT NULL, department_pattern TEXT NOT NULL,
  phone TEXT, email TEXT, passcode_hash TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE, available BOOLEAN NOT NULL DEFAULT TRUE,
  last_assigned_at TIMESTAMPTZ);
INSERT INTO public.officers (staff_id, name, department_pattern) VALUES
 ('AMC-FO-1001','R. Gawande','electric|street ?light'),
 ('AMC-FO-1002','V. Deshpande','water (supply|operations)'),
 ('AMC-FO-1003','M. Kale','\mroads?\M|public works'),
 ('AMC-FO-1004','A. Bansod','sanitation|solid waste|garbage')
 ON CONFLICT DO NOTHING;
ALTER TABLE public.officers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS officer_staff_id TEXT REFERENCES public.officers(staff_id);
CREATE INDEX IF NOT EXISTS idx_tickets_officer_status ON public.tickets(officer_staff_id, status);
CREATE TABLE IF NOT EXISTS public.officer_assignment_history (
  id BIGSERIAL PRIMARY KEY, ticket_id TEXT NOT NULL, previous_staff_id TEXT, new_staff_id TEXT,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
ALTER TABLE public.officer_assignment_history ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.assign_officer() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o public.officers;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.department IS NOT DISTINCT FROM OLD.department THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(814003);
  SELECT f.* INTO o FROM public.officers f
   WHERE f.active AND f.available AND NEW.department ~* f.department_pattern
   ORDER BY (SELECT COUNT(*) FROM public.tickets t WHERE t.officer_staff_id = f.staff_id
              AND t.status NOT IN ('Pending Verification','Verified Fixed','Resolved')),
            f.last_assigned_at NULLS FIRST, f.staff_id
   LIMIT 1;
  NEW.officer_staff_id := o.staff_id;
  NEW.officer := COALESCE(o.name, 'Unassigned (pending assignment)');
  UPDATE public.officers SET last_assigned_at = clock_timestamp() WHERE staff_id = o.staff_id;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.log_officer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.officer_assignment_history(ticket_id, new_staff_id) VALUES (NEW.id, NEW.officer_staff_id);
  ELSIF NEW.officer_staff_id IS DISTINCT FROM OLD.officer_staff_id THEN
    INSERT INTO public.officer_assignment_history(ticket_id, previous_staff_id, new_staff_id) VALUES (NEW.id, OLD.officer_staff_id, NEW.officer_staff_id);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_assign_officer ON public.tickets;
CREATE TRIGGER trg_assign_officer BEFORE INSERT OR UPDATE OF department ON public.tickets FOR EACH ROW EXECUTE FUNCTION public.assign_officer();
DROP TRIGGER IF EXISTS trg_log_officer ON public.tickets;
CREATE TRIGGER trg_log_officer AFTER INSERT OR UPDATE ON public.tickets FOR EACH ROW EXECUTE FUNCTION public.log_officer();
