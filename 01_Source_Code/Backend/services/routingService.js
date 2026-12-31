/**
 * CivicSetu — Centralized Automated Complaint Routing & Officer Assignment Service
 *
 * Strictly enforces:
 *  - Authoritative DB-backed category -> department mapping (public.complaint_categories / public.departments).
 *  - Never trusts frontend-supplied department names or officer IDs.
 *  - Never assigns complaints randomly or sends all complaints to one department.
 *  - Only active & available officers belonging to the mapped department can receive assignments.
 *  - Ward/geography matching (ward_pattern) is evaluated BEFORE workload balancing.
 *  - Workload balancing picks the eligible officer with the lowest active pending/in-progress count
 *    (tie-break: last_assigned_at ASC NULLS FIRST, staff_id ASC) under pg_advisory_xact_lock(814003).
 *
 * Error Handling Cases:
 *  - CASE A: Valid category + active officer -> auto-assign department & officer (ASSIGNED)
 *  - CASE B: Valid category + NO active officer -> assign department, mark UNASSIGNED, notify admins
 *  - CASE C: Unknown category -> do NOT assign random department; mark PENDING_ADMIN_REVIEW & notify admins
 *  - CASE D: Inactive officer -> excluded from selection and rejected on manual reassignment
 *  - CASE E: Mapping changes -> affect NEW complaints only; historical complaints keep original mapping
 *  - CASE F: Duplicate submissions -> handled atomically by caller's requestKey & fingerprint advisory locks
 */

const CLOSED_STATUSES = new Set(['Pending Verification', 'Verified Fixed', 'Resolved']);
const PRIORITY_MAP = {
  CRITICAL: 'Critical',
  HIGH: 'High',
  MEDIUM: 'Medium',
  LOW: 'Low'
};

function normalizePriority(raw) {
  const k = String(raw || '').trim().toUpperCase();
  return PRIORITY_MAP[k] || 'Medium';
}

function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesWard(officer, ward) {
  if (!officer || !officer.ward_pattern || !ward) return false;
  try {
    return new RegExp(officer.ward_pattern, 'i').test(String(ward));
  } catch {
    return String(ward).toLowerCase().includes(String(officer.ward_pattern).toLowerCase());
  }
}

/**
 * Resolves a complaint's authoritative category and department from public.complaint_categories
 * and public.departments. NEVER falls back to a random department.
 *
 * Resolution order:
 *  1. Exact active category_id (e.g. 'C003')
 *  2. Exact case-insensitive match on subcategory or "category - subcategory"
 *  3. Exact case-insensitive match on category when unambiguous (or single best category match)
 *  Returns null if unknown -> caller handles CASE C (PENDING_ADMIN_REVIEW).
 */
async function resolveCategoryMapping(db, { categoryId, category, subcategory } = {}) {
  const cid = String(categoryId || '').trim().toUpperCase();
  const catText = String(category || '').trim();
  const subText = String(subcategory || '').trim();

  if (cid) {
    const r = await db.query(
      `SELECT c.*, d.department_name AS dir_department_name, d.active AS department_active
         FROM public.complaint_categories c
         JOIN public.departments d ON d.department_id = c.responsible_department_id
        WHERE UPPER(c.category_id) = $1 AND c.active = TRUE AND d.active = TRUE
        LIMIT 1`,
      [cid]
    );
    if (r.rows.length) {
      return {
        ...r.rows[0],
        responsible_department: r.rows[0].dir_department_name || r.rows[0].responsible_department,
        matchType: 'category_id'
      };
    }
    // Explicit category_id provided but does not exist or is inactive -> strict CASE C
    return null;
  }

  // Try matching subcategory / category label strictly against authoritative table
  const candidates = [subText, catText].filter(Boolean);
  for (const label of candidates) {
    const r = await db.query(
      `SELECT c.*, d.department_name AS dir_department_name, d.active AS department_active
         FROM public.complaint_categories c
         JOIN public.departments d ON d.department_id = c.responsible_department_id
        WHERE c.active = TRUE AND d.active = TRUE
          AND (
            LOWER(c.subcategory) = LOWER($1)
            OR LOWER(c.category || ' - ' || c.subcategory) = LOWER($1)
            OR LOWER(c.category || ' / ' || c.subcategory) = LOWER($1)
            OR LOWER(c.category_id || ' — ' || c.subcategory) = LOWER($1)
          )
        ORDER BY c.category_id ASC
        LIMIT 1`,
      [label]
    );
    if (r.rows.length) {
      return {
        ...r.rows[0],
        responsible_department: r.rows[0].dir_department_name || r.rows[0].responsible_department,
        matchType: 'subcategory_exact'
      };
    }
  }

  if (catText) {
    const r = await db.query(
      `SELECT c.*, d.department_name AS dir_department_name, d.active AS department_active
         FROM public.complaint_categories c
         JOIN public.departments d ON d.department_id = c.responsible_department_id
        WHERE c.active = TRUE AND d.active = TRUE
          AND LOWER(c.category) = LOWER($1)
        ORDER BY c.category_id ASC
        LIMIT 1`,
      [catText]
    );
    if (r.rows.length) {
      return {
        ...r.rows[0],
        responsible_department: r.rows[0].dir_department_name || r.rows[0].responsible_department,
        matchType: 'category_exact'
      };
    }
  }

  return null;
}

/**
 * Selects the best active & available officer belonging strictly to the target department.
 * Prefers officers whose ward_pattern matches the complaint ward BEFORE workload balancing.
 * Breaks ties by lowest active open complaint count, then last_assigned_at ASC NULLS FIRST, then staff_id.
 */
async function selectEligibleOfficer(db, { departmentId, departmentName, ward } = {}) {
  if (!departmentId && !departmentName) return null;

  await db.query('SELECT pg_advisory_xact_lock(814003)');

  const officersRes = await db.query(
    `SELECT f.staff_id, f.name, f.department_id, f.department_name, f.department_pattern,
            f.designation, f.ward_pattern, f.active, f.available, f.last_assigned_at,
            COALESCE((
              SELECT COUNT(*)::int
                FROM public.tickets t
               WHERE t.archived_at IS NULL
                 AND COALESCE(t.assigned_officer_id, t.officer_staff_id) = f.staff_id
                 AND t.status NOT IN ('Pending Verification', 'Verified Fixed', 'Resolved')
            ), 0) AS open_count
       FROM public.officers f
      WHERE f.active = TRUE
        AND f.available = TRUE
        AND (
          ($1::text IS NOT NULL AND f.department_id = $1)
          OR ($1::text IS NULL AND $2::text IS NOT NULL AND $2 ~* f.department_pattern)
        )
      ORDER BY open_count ASC, f.last_assigned_at ASC NULLS FIRST, f.staff_id ASC`,
    [departmentId || null, departmentName || null]
  );

  const eligible = officersRes.rows || [];
  if (!eligible.length) return null;

  // Ward/geographical assignment takes precedence BEFORE general workload balancing
  const wardMatched = ward ? eligible.filter((o) => matchesWard(o, ward)) : [];
  const poolList = wardMatched.length ? wardMatched : eligible;

  // poolList is already ordered by (open_count ASC, last_assigned_at ASC NULLS FIRST, staff_id ASC)
  const chosen = poolList[0];
  await db.query('UPDATE public.officers SET last_assigned_at = clock_timestamp() WHERE staff_id = $1', [chosen.staff_id]);
  return {
    ...chosen,
    matchedByWard: wardMatched.length > 0
  };
}

/**
 * Notify all authorized senior/admin users in public.notifications (non-fatal if table missing).
 */
async function notifyAdmins(db, ticketId, message) {
  try {
    const admins = await db.query(`SELECT id FROM public.users WHERE role = 'senior'`);
    for (const a of admins.rows || []) {
      await db.query(
        `INSERT INTO public.notifications (user_id, ticket_id, message, created_at)
         VALUES ($1, $2, $3, NOW())`,
        [a.id, ticketId || null, String(message).slice(0, 480)]
      );
    }
  } catch (_err) {
    // Non-fatal in minimal test setups
  }
}

/**
 * Queue a complaint for administrator review (CASE B / CASE C).
 */
async function queueAdminReview(db, text, reason) {
  try {
    await db.query(
      `INSERT INTO public.review_queue (text, why, time_label) VALUES ($1, $2, 'Just now')`,
      [String(text || '').slice(0, 500), String(reason || '').slice(0, 200)]
    );
  } catch (_err) {
    // Non-fatal in minimal test setups
  }
}

/**
 * Main automated routing entry point executed inside the complaint creation transaction.
 * Strictly implements Cases A, B, C, D.
 */
async function routeComplaint(db, { categoryId, category, subcategory, ward, summary } = {}) {
  const mapping = await resolveCategoryMapping(db, { categoryId, category, subcategory });

  // CASE C: Unknown category -> do NOT assign a random department; flag for admin review
  if (!mapping) {
    const label = categoryId || subcategory || category || 'unspecified';
    return {
      caseCode: 'C',
      matched: false,
      categoryId: categoryId ? String(categoryId).trim().toUpperCase() : null,
      categoryName: category || 'Uncategorized',
      departmentId: null,
      departmentName: 'Pending Admin Review',
      officerStaffId: null,
      officerName: 'Pending Admin Review',
      assignmentStatus: 'PENDING_ADMIN_REVIEW',
      assignedAt: null,
      requiresHumanReview: true,
      identityProtected: false,
      slaDays: null,
      defaultPriority: null,
      evidenceMode: null,
      policySource: 'unmapped_category_review',
      routingError: `Unknown or inactive complaint category: "${label}". Flagged for administrator review.`,
      matchedByWard: false
    };
  }

  // Valid category & department found -> find an active, eligible officer in that department
  const officer = await selectEligibleOfficer(db, {
    departmentId: mapping.responsible_department_id,
    departmentName: mapping.responsible_department,
    ward
  });

  // CASE B: Valid category & department, but NO active eligible officer -> assign dept, mark UNASSIGNED
  if (!officer) {
    return {
      caseCode: 'B',
      matched: true,
      categoryId: mapping.category_id,
      categoryName: `${mapping.category} — ${mapping.subcategory}`,
      departmentId: mapping.responsible_department_id,
      departmentName: mapping.responsible_department,
      officerStaffId: null,
      officerName: 'Unassigned (pending assignment)',
      assignmentStatus: 'UNASSIGNED',
      assignedAt: null,
      requiresHumanReview: Boolean(mapping.sensitive || !mapping.auto_resolution_allowed),
      identityProtected: Boolean(mapping.identity_hiding),
      slaDays: Number(mapping.sla_days || 3),
      defaultPriority: normalizePriority(mapping.default_priority),
      evidenceMode: mapping.evidence_mode || 'officer_note',
      policySource: 'department_category_master',
      routingError: `No active officer available in ${mapping.responsible_department} (${mapping.responsible_department_id}). Marked UNASSIGNED for admin action.`,
      matchedByWard: false
    };
  }

  // CASE A: Valid category + active eligible officer -> fully auto-assigned
  return {
    caseCode: 'A',
    matched: true,
    categoryId: mapping.category_id,
    categoryName: `${mapping.category} — ${mapping.subcategory}`,
    departmentId: mapping.responsible_department_id,
    departmentName: mapping.responsible_department,
    officerStaffId: officer.staff_id,
    officerName: officer.name,
    assignmentStatus: 'ASSIGNED',
    assignedAt: new Date(),
    requiresHumanReview: Boolean(mapping.sensitive || !mapping.auto_resolution_allowed),
    identityProtected: Boolean(mapping.identity_hiding),
    slaDays: Number(mapping.sla_days || 3),
    defaultPriority: normalizePriority(mapping.default_priority),
    evidenceMode: mapping.evidence_mode || 'officer_note',
    policySource: officer.matchedByWard ? 'department_category_ward_match' : 'department_category_workload',
    routingError: null,
    matchedByWard: Boolean(officer.matchedByWard),
    officerOpenCountBefore: Number(officer.open_count || 0)
  };
}

/**
 * Load public-safe active categories and departments for the citizen registration form.
 * NEVER includes officer credentials, passcode hashes, or private contact emails.
 */
async function getPublicCategoryDirectory(db) {
  const [cats, depts] = await Promise.all([
    db.query(
      `SELECT c.category_id, c.category, c.subcategory, c.responsible_department_id,
              d.department_name AS responsible_department, c.sla_days, c.sensitive,
              c.identity_hiding, c.default_priority, c.auto_resolution_allowed,
              c.required_fields, c.evidence_mode
         FROM public.complaint_categories c
         JOIN public.departments d ON d.department_id = c.responsible_department_id
        WHERE c.active = TRUE AND d.active = TRUE
        ORDER BY c.category_id ASC`
    ),
    db.query(
      `SELECT department_id, department_name, service_scope, jurisdiction_type
         FROM public.departments
        WHERE active = TRUE
        ORDER BY department_id ASC`
    )
  ]);
  return { categories: cats.rows, departments: depts.rows };
}

/**
 * Admin overview: all departments with complaint counts, all categories with mappings,
 * all officers (without passcode_hash!) with pending/in-progress counts, and tickets needing attention.
 */
async function getAdminRoutingOverview(db) {
  const [depts, cats, officers, queue] = await Promise.all([
    db.query(
      `SELECT d.department_id, d.department_name, d.service_scope, d.jurisdiction_type,
              d.jurisdiction_mapping, d.contact_email_demo, d.contact_channel, d.is_real_contact,
              d.active, d.notes, d.created_at, d.updated_at,
              COUNT(DISTINCT t.id) FILTER (WHERE t.archived_at IS NULL)::int AS total_complaints,
              COUNT(DISTINCT t.id) FILTER (WHERE t.archived_at IS NULL AND t.status NOT IN ('Pending Verification','Verified Fixed','Resolved'))::int AS pending_complaints,
              COUNT(DISTINCT o.staff_id) FILTER (WHERE o.active = TRUE)::int AS active_officers
         FROM public.departments d
         LEFT JOIN public.tickets t ON (t.department_id = d.department_id OR (t.department_id IS NULL AND LOWER(t.department) = LOWER(d.department_name)))
         LEFT JOIN public.officers o ON o.department_id = d.department_id
        GROUP BY d.department_id
        ORDER BY d.department_id ASC`
    ),
    db.query(
      `SELECT c.category_id, c.category, c.subcategory, c.responsible_department_id,
              d.department_name AS responsible_department, c.default_assignee, c.sla_days,
              c.sensitive, c.identity_hiding, c.default_priority, c.auto_resolution_allowed,
              c.policy_note, c.required_fields, c.evidence_mode, c.active, c.updated_at
         FROM public.complaint_categories c
         JOIN public.departments d ON d.department_id = c.responsible_department_id
        ORDER BY c.category_id ASC`
    ),
    db.query(
      `SELECT o.staff_id, o.name, o.department_id,
              COALESCE(d.department_name, o.department_name) AS department_name,
              o.designation, o.ward_pattern, o.phone, o.email, o.active, o.available,
              o.last_assigned_at, o.updated_at,
              COUNT(t.id) FILTER (WHERE t.archived_at IS NULL)::int AS total_assigned,
              COUNT(t.id) FILTER (WHERE t.archived_at IS NULL AND t.status NOT IN ('Pending Verification','Verified Fixed','Resolved'))::int AS pending_complaints
         FROM public.officers o
         LEFT JOIN public.departments d ON d.department_id = o.department_id
         LEFT JOIN public.tickets t ON COALESCE(t.assigned_officer_id, t.officer_staff_id) = o.staff_id
        GROUP BY o.staff_id, d.department_name
        ORDER BY o.department_id NULLS LAST, o.staff_id ASC`
    ),
    db.query(
      `SELECT id, complaint_id, summary, category, category_id, department, department_id,
              ward, status, priority, assignment_status, routing_error, created_at
         FROM public.tickets
        WHERE archived_at IS NULL
          AND (assignment_status IN ('UNASSIGNED', 'PENDING_ADMIN_REVIEW') OR (officer_staff_id IS NULL AND assigned_officer_id IS NULL))
        ORDER BY created_at DESC
        LIMIT 100`
    )
  ]);

  return {
    departments: depts.rows,
    categories: cats.rows,
    officers: officers.rows,
    needsAttention: queue.rows
  };
}

module.exports = {
  CLOSED_STATUSES,
  normalizePriority,
  escapeRegex,
  matchesWard,
  resolveCategoryMapping,
  selectEligibleOfficer,
  notifyAdmins,
  queueAdminReview,
  routeComplaint,
  getPublicCategoryDirectory,
  getAdminRoutingOverview
};
