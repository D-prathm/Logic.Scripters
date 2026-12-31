/**
 * CivicSetu — Automated Complaint Routing & Admin Configuration Routes
 *
 * Security:
 *  - Public/citizen endpoint GET /api/routing/categories exposes ONLY active categories
 *    and departments (zero officer credentials, zero passcode hashes, zero contact emails).
 *  - All /api/admin/* endpoints strictly enforce auth('senior') + adminGateway.
 *  - Assigning an inactive officer is strictly rejected (HTTP 400).
 *  - Mapping updates (PUT /api/admin/categories/:id) affect NEW complaints only;
 *    historical complaints retain their original department_id, officer, and history.
 */

const sec = require('../security');
const routing = require('../services/routingService');

function attachRoutingRoutes(app, pool, { auth, gateway, tx, ledger, view, changed, audit, handleDbError }) {
  // Enforce admin gateway on all routing configuration routes
  app.use('/api/admin/routing', gateway);
  app.use('/api/admin/departments', gateway);
  app.use('/api/admin/categories', gateway);
  app.use('/api/admin/officers', gateway);
  app.use('/api/admin/complaints', gateway);

  // ---- Citizen / Public-Safe Category & Department Directory ----
  app.get('/api/routing/categories', async (_req, res) => {
    try {
      const data = await routing.getPublicCategoryDirectory(pool);
      return res.json({ ok: true, ...data });
    } catch (err) {
      return handleDbError(res, err, 'Could not load complaint categories.');
    }
  });

  // ---- Admin Overview (Departments, Categories, Officers, Needs Attention) ----
  app.get('/api/admin/routing/overview', auth('senior'), async (_req, res) => {
    try {
      const overview = await routing.getAdminRoutingOverview(pool);
      return res.json({ ok: true, ...overview });
    } catch (err) {
      return handleDbError(res, err, 'Could not load routing overview.');
    }
  });

  // ---- Departments CRUD ----
  app.post('/api/admin/departments', auth('senior'), async (req, res) => {
    const b = req.body || {};
    const departmentId = sec.text(b.department_id, 20).toUpperCase();
    const departmentName = sec.text(b.department_name, 120);
    if (!departmentId || !/^[A-Z0-9_-]{2,20}$/.test(departmentId)) {
      return res.status(400).json({ ok: false, error: 'Valid department_id is required (e.g. D029).' });
    }
    if (!departmentName || departmentName.length < 3) {
      return res.status(400).json({ ok: false, error: 'department_name is required (at least 3 characters).' });
    }
    try {
      const r = await pool.query(
        `INSERT INTO public.departments
         (department_id, department_name, service_scope, jurisdiction_type, jurisdiction_mapping, contact_email_demo, contact_channel, mock_webhook_id, is_real_contact, notes, active, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,TRUE,NOW())
         RETURNING department_id, department_name, service_scope, jurisdiction_type, jurisdiction_mapping, contact_email_demo, contact_channel, is_real_contact, notes, active, created_at, updated_at`,
        [
          departmentId,
          departmentName,
          sec.text(b.service_scope, 300) || null,
          sec.text(b.jurisdiction_type, 60) || 'District-wide',
          sec.text(b.jurisdiction_mapping, 500) || null,
          sec.text(b.contact_email_demo, 160) || null,
          sec.text(b.contact_channel, 120) || null,
          sec.text(b.mock_webhook_id, 80) || null,
          Boolean(b.is_real_contact),
          sec.text(b.notes, 300) || null
        ]
      );
      if (audit) audit(`user:${req.user.id}`, 'DEPARTMENT_CREATED', departmentId);
      changed();
      return res.status(201).json({ ok: true, department: r.rows[0] });
    } catch (err) {
      if (err.code === '23505') return res.status(409).json({ ok: false, error: 'A department with that ID or name already exists.' });
      return handleDbError(res, err, 'Could not create department.');
    }
  });

  app.put('/api/admin/departments/:id', auth('senior'), async (req, res) => {
    const id = sec.text(req.params.id, 20).toUpperCase();
    const b = req.body || {};
    try {
      const existing = (await pool.query('SELECT * FROM public.departments WHERE department_id = $1', [id])).rows[0];
      if (!existing) return res.status(404).json({ ok: false, error: 'Department not found.' });
      const newName = b.department_name !== undefined ? sec.text(b.department_name, 120) : existing.department_name;
      if (!newName || newName.length < 3) return res.status(400).json({ ok: false, error: 'Invalid department_name.' });
      const r = await pool.query(
        `UPDATE public.departments
            SET department_name = $2,
                service_scope = $3,
                jurisdiction_type = $4,
                contact_email_demo = $5,
                notes = $6,
                active = $7,
                updated_at = NOW()
          WHERE department_id = $1
          RETURNING department_id, department_name, service_scope, jurisdiction_type, contact_email_demo, notes, active, updated_at`,
        [
          id,
          newName,
          b.service_scope !== undefined ? sec.text(b.service_scope, 300) : existing.service_scope,
          b.jurisdiction_type !== undefined ? sec.text(b.jurisdiction_type, 60) : existing.jurisdiction_type,
          b.contact_email_demo !== undefined ? sec.text(b.contact_email_demo, 160) : existing.contact_email_demo,
          b.notes !== undefined ? sec.text(b.notes, 300) : existing.notes,
          b.active !== undefined ? Boolean(b.active) : existing.active
        ]
      );
      if (newName !== existing.department_name) {
        await pool.query('UPDATE public.complaint_categories SET responsible_department = $2, updated_at = NOW() WHERE responsible_department_id = $1', [id, newName]);
        await pool.query('UPDATE public.officers SET department_name = $2, updated_at = NOW() WHERE department_id = $1', [id, newName]);
      }
      if (audit) audit(`user:${req.user.id}`, 'DEPARTMENT_UPDATED', id);
      changed();
      return res.json({ ok: true, department: r.rows[0] });
    } catch (err) {
      if (err.code === '23505') return res.status(409).json({ ok: false, error: 'Department name already in use.' });
      return handleDbError(res, err, 'Could not update department.');
    }
  });

  // ---- Categories & Strict Category -> Department Mapping CRUD ----
  app.post('/api/admin/categories', auth('senior'), async (req, res) => {
    const b = req.body || {};
    const categoryId = sec.text(b.category_id, 20).toUpperCase();
    const category = sec.text(b.category, 120);
    const subcategory = sec.text(b.subcategory, 160);
    const deptId = sec.text(b.responsible_department_id, 20).toUpperCase();
    const slaDays = Number.isInteger(Number(b.sla_days)) && Number(b.sla_days) > 0 ? Number(b.sla_days) : 3;
    const priority = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].includes(String(b.default_priority || 'MEDIUM').toUpperCase())
      ? String(b.default_priority || 'MEDIUM').toUpperCase() : 'MEDIUM';

    if (!categoryId || !/^[A-Z0-9_-]{2,20}$/.test(categoryId)) {
      return res.status(400).json({ ok: false, error: 'Valid category_id is required (e.g. C051).' });
    }
    if (!category || !subcategory || !deptId) {
      return res.status(400).json({ ok: false, error: 'category, subcategory, and responsible_department_id are required.' });
    }

    try {
      const dept = (await pool.query('SELECT department_id, department_name, active FROM public.departments WHERE department_id = $1', [deptId])).rows[0];
      if (!dept || !dept.active) return res.status(400).json({ ok: false, error: 'Responsible department does not exist or is inactive.' });

      const r = await pool.query(
        `INSERT INTO public.complaint_categories
         (category_id, category, subcategory, responsible_department_id, responsible_department, default_assignee, sla_days, sensitive, identity_hiding, default_priority, auto_resolution_allowed, policy_note, required_fields, evidence_mode, active, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,TRUE,NOW())
         RETURNING *`,
        [
          categoryId, category, subcategory, dept.department_id, dept.department_name,
          sec.text(b.default_assignee, 160) || `${dept.department_name} - Duty Officer`,
          slaDays, Boolean(b.sensitive), Boolean(b.identity_hiding), priority,
          b.auto_resolution_allowed !== undefined ? Boolean(b.auto_resolution_allowed) : true,
          sec.text(b.policy_note, 300) || 'Configured via Admin Routing Console',
          sec.text(b.required_fields, 200) || '',
          ['before_after', 'officer_note'].includes(b.evidence_mode) ? b.evidence_mode : 'officer_note'
        ]
      );
      if (audit) audit(`user:${req.user.id}`, 'CATEGORY_CREATED', `${categoryId}->${dept.department_id}`);
      changed();
      return res.status(201).json({ ok: true, category: r.rows[0] });
    } catch (err) {
      if (err.code === '23505') return res.status(409).json({ ok: false, error: 'A category with that category_id already exists.' });
      return handleDbError(res, err, 'Could not create complaint category.');
    }
  });

  // CASE E: Mapping changes ONLY affect new complaints; historical tickets remain untouched.
  app.put('/api/admin/categories/:id', auth('senior'), async (req, res) => {
    const id = sec.text(req.params.id, 20).toUpperCase();
    const b = req.body || {};
    try {
      const existing = (await pool.query('SELECT * FROM public.complaint_categories WHERE category_id = $1', [id])).rows[0];
      if (!existing) return res.status(404).json({ ok: false, error: 'Category not found.' });

      let deptId = existing.responsible_department_id;
      let deptName = existing.responsible_department;
      if (b.responsible_department_id) {
        const wantedDept = sec.text(b.responsible_department_id, 20).toUpperCase();
        const dept = (await pool.query('SELECT department_id, department_name, active FROM public.departments WHERE department_id = $1', [wantedDept])).rows[0];
        if (!dept || !dept.active) return res.status(400).json({ ok: false, error: 'Target department does not exist or is inactive.' });
        deptId = dept.department_id;
        deptName = dept.department_name;
      }

      const slaDays = b.sla_days !== undefined
        ? (Number.isInteger(Number(b.sla_days)) && Number(b.sla_days) > 0 ? Number(b.sla_days) : existing.sla_days)
        : existing.sla_days;
      const priority = b.default_priority && ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].includes(String(b.default_priority).toUpperCase())
        ? String(b.default_priority).toUpperCase() : existing.default_priority;

      const r = await pool.query(
        `UPDATE public.complaint_categories
            SET category = $2,
                subcategory = $3,
                responsible_department_id = $4,
                responsible_department = $5,
                sla_days = $6,
                default_priority = $7,
                sensitive = $8,
                identity_hiding = $9,
                auto_resolution_allowed = $10,
                active = $11,
                updated_at = NOW()
          WHERE category_id = $1
          RETURNING *`,
        [
          id,
          b.category !== undefined ? sec.text(b.category, 120) : existing.category,
          b.subcategory !== undefined ? sec.text(b.subcategory, 160) : existing.subcategory,
          deptId,
          deptName,
          slaDays,
          priority,
          b.sensitive !== undefined ? Boolean(b.sensitive) : existing.sensitive,
          b.identity_hiding !== undefined ? Boolean(b.identity_hiding) : existing.identity_hiding,
          b.auto_resolution_allowed !== undefined ? Boolean(b.auto_resolution_allowed) : existing.auto_resolution_allowed,
          b.active !== undefined ? Boolean(b.active) : existing.active
        ]
      );
      if (audit) audit(`user:${req.user.id}`, 'CATEGORY_MAPPING_UPDATED', `${id}:${existing.responsible_department_id}->${deptId}`);
      changed();
      return res.json({
        ok: true,
        category: r.rows[0],
        note: 'Mapping updated. New complaints will use this department; historical complaints remain unchanged.'
      });
    } catch (err) {
      return handleDbError(res, err, 'Could not update category mapping.');
    }
  });

  // ---- Officers CRUD (NEVER exposes passcode_hash!) ----
  app.post('/api/admin/officers', auth('senior'), async (req, res) => {
    const b = req.body || {};
    const staffId = sec.text(b.staff_id, 40).toUpperCase();
    const name = sec.text(b.name, 120);
    const deptId = sec.text(b.department_id, 20).toUpperCase();
    if (!staffId || !/^[A-Z0-9_-]{3,40}$/.test(staffId)) {
      return res.status(400).json({ ok: false, error: 'Valid staff_id is required (e.g. AMC-FO-1005).' });
    }
    if (!name || name.length < 2 || !deptId) {
      return res.status(400).json({ ok: false, error: 'name and department_id are required.' });
    }

    try {
      const dept = (await pool.query('SELECT department_id, department_name, active FROM public.departments WHERE department_id = $1', [deptId])).rows[0];
      if (!dept) return res.status(400).json({ ok: false, error: 'Department does not exist.' });

      const pattern = `^${routing.escapeRegex(dept.department_name)}$`;
      const passRaw = String(b.passcode || '').replace(/[\s-]/g, '').toUpperCase();
      const passcodeHash = passRaw ? sec.hashPasscode(passRaw) : null;

      const r = await pool.query(
        `INSERT INTO public.officers
         (staff_id, name, department_pattern, department_id, department_name, designation, ward_pattern, phone, email, passcode_hash, active, available, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NOW())
         RETURNING staff_id, name, department_id, department_name, designation, ward_pattern, phone, email, active, available, last_assigned_at, updated_at`,
        [
          staffId, name, pattern, dept.department_id, dept.department_name,
          sec.text(b.designation, 80) || 'Field Officer',
          sec.text(b.ward_pattern, 160) || null,
          sec.text(b.phone, 20) || null,
          sec.text(b.email, 160) || null,
          passcodeHash,
          b.active !== undefined ? Boolean(b.active) : true,
          b.available !== undefined ? Boolean(b.available) : true
        ]
      );
      if (audit) audit(`user:${req.user.id}`, 'OFFICER_CREATED', `${staffId}->${dept.department_id}`);
      changed();
      return res.status(201).json({ ok: true, officer: r.rows[0] });
    } catch (err) {
      if (err.code === '23505') return res.status(409).json({ ok: false, error: 'An officer with that staff_id already exists.' });
      return handleDbError(res, err, 'Could not create officer.');
    }
  });

  app.put('/api/admin/officers/:staffId', auth('senior'), async (req, res) => {
    const staffId = sec.text(req.params.staffId, 40).toUpperCase();
    const b = req.body || {};
    try {
      const existing = (await pool.query('SELECT * FROM public.officers WHERE staff_id = $1', [staffId])).rows[0];
      if (!existing) return res.status(404).json({ ok: false, error: 'Officer not found.' });

      let deptId = existing.department_id;
      let deptName = existing.department_name;
      let pattern = existing.department_pattern;
      if (b.department_id !== undefined && b.department_id !== null && String(b.department_id).trim() !== '') {
        const wantedDept = sec.text(b.department_id, 20).toUpperCase();
        const dept = (await pool.query('SELECT department_id, department_name FROM public.departments WHERE department_id = $1', [wantedDept])).rows[0];
        if (!dept) return res.status(400).json({ ok: false, error: 'Department does not exist.' });
        deptId = dept.department_id;
        deptName = dept.department_name;
        pattern = `^${routing.escapeRegex(dept.department_name)}$`;
      }

      // Preserve existing passcode_hash unless admin explicitly supplies a new non-empty passcode
      const newPass = b.passcode ? sec.hashPasscode(String(b.passcode).replace(/[\s-]/g, '').toUpperCase()) : existing.passcode_hash;

      const r = await pool.query(
        `UPDATE public.officers
            SET name = $2,
                department_id = $3,
                department_name = $4,
                department_pattern = $5,
                designation = $6,
                ward_pattern = $7,
                phone = $8,
                email = $9,
                active = $10,
                available = $11,
                passcode_hash = $12,
                updated_at = NOW()
          WHERE staff_id = $1
          RETURNING staff_id, name, department_id, department_name, designation, ward_pattern, phone, email, active, available, last_assigned_at, updated_at`,
        [
          staffId,
          b.name !== undefined ? sec.text(b.name, 120) : existing.name,
          deptId,
          deptName,
          pattern,
          b.designation !== undefined ? sec.text(b.designation, 80) : existing.designation,
          b.ward_pattern !== undefined ? (sec.text(b.ward_pattern, 160) || null) : existing.ward_pattern,
          b.phone !== undefined ? (sec.text(b.phone, 20) || null) : existing.phone,
          b.email !== undefined ? (sec.text(b.email, 160) || null) : existing.email,
          b.active !== undefined ? Boolean(b.active) : existing.active,
          b.available !== undefined ? Boolean(b.available) : existing.available,
          newPass
        ]
      );
      if (audit) audit(`user:${req.user.id}`, 'OFFICER_UPDATED', `${staffId}:active=${r.rows[0].active}:dept=${deptId || 'none'}`);
      changed();
      return res.json({ ok: true, officer: r.rows[0] });
    } catch (err) {
      return handleDbError(res, err, 'Could not update officer.');
    }
  });

  // ---- Admin Manual Reassignment (Preserves SLA deadline; logs full dept + officer history) ----
  app.post('/api/admin/complaints/:id/reassign', auth('senior'), async (req, res) => {
    const id = sec.text(req.params.id, 64);
    const b = req.body || {};
    const reason = sec.text(b.reason || b.note, 300) || 'Administrative reassignment';
    const wantedDeptId = sec.text(b.department_id, 20).toUpperCase() || null;
    const wantedOfficerId = sec.text(b.officer_staff_id || b.assigned_officer_id, 40).toUpperCase() || null;

    if (!wantedDeptId && !wantedOfficerId) {
      return res.status(400).json({ ok: false, error: 'Provide department_id and/or officer_staff_id to reassign.' });
    }

    try {
      const out = await tx(async (db) => {
        const t = (await db.query('SELECT * FROM public.tickets WHERE UPPER(id) = UPPER($1) OR UPPER(complaint_id) = UPPER($1) FOR UPDATE', [id])).rows[0];
        if (!t) return { code: 404, error: 'Complaint not found.' };

        let dept = null;
        if (wantedDeptId) {
          dept = (await db.query('SELECT department_id, department_name, active FROM public.departments WHERE department_id = $1', [wantedDeptId])).rows[0];
          if (!dept || !dept.active) return { code: 400, error: 'Target department does not exist or is inactive.' };
        } else if (t.department_id) {
          dept = (await db.query('SELECT department_id, department_name, active FROM public.departments WHERE department_id = $1', [t.department_id])).rows[0];
        }

        let officer = null;
        let assignStatus = 'UNASSIGNED';
        if (wantedOfficerId) {
          officer = (await db.query('SELECT staff_id, name, department_id, department_name, active, available FROM public.officers WHERE staff_id = $1', [wantedOfficerId])).rows[0];
          if (!officer) return { code: 404, error: 'Officer not found.' };
          // CASE D: Strictly prevent assigning inactive officers
          if (!officer.active) return { code: 400, error: `Officer ${officer.staff_id} (${officer.name}) is inactive and cannot receive assignments.` };
          if (dept && officer.department_id && officer.department_id !== dept.department_id) {
            return { code: 400, error: `Officer ${officer.staff_id} belongs to ${officer.department_id}, not ${dept.department_id}.` };
          }
          if (!dept && officer.department_id) {
            dept = { department_id: officer.department_id, department_name: officer.department_name || t.department };
          }
          assignStatus = 'ASSIGNED';
        } else if (dept) {
          officer = await routing.selectEligibleOfficer(db, {
            departmentId: dept.department_id,
            departmentName: dept.department_name,
            ward: t.ward
          });
          assignStatus = officer ? 'ASSIGNED' : 'UNASSIGNED';
        }

        const newDeptId = dept ? dept.department_id : t.department_id;
        const newDeptName = dept ? dept.department_name : t.department;
        const newOfficerId = officer ? officer.staff_id : null;
        const newOfficerName = officer ? officer.name : 'Unassigned (pending assignment)';
        const prevOfficerId = t.assigned_officer_id || t.officer_staff_id || null;
        const msg = officer
          ? `Admin reassigned to ${newDeptName} · ${newOfficerName} (${newOfficerId}): ${reason}`
          : `Admin reassigned to ${newDeptName} (no active officer available — UNASSIGNED): ${reason}`;

        const upd = await db.query(
          `UPDATE public.tickets
              SET department_id = $2,
                  department = $3,
                  officer_staff_id = $4,
                  assigned_officer_id = $4,
                  officer = $5,
                  assigned_at = CASE WHEN $4 IS NOT NULL THEN NOW() ELSE NULL END,
                  assignment_status = $6,
                  assignment_policy_source = 'manual_reassignment',
                  routing_error = $7,
                  requires_human_review = CASE WHEN $6 = 'ASSIGNED' AND assignment_status = 'PENDING_ADMIN_REVIEW' THEN FALSE ELSE requires_human_review END,
                  timeline = $8::jsonb,
                  updated_at = NOW()
            WHERE id = $1
            RETURNING *`,
          [
            t.id, newDeptId, newDeptName, newOfficerId, newOfficerName, assignStatus,
            officer ? null : `No active officer available in ${newDeptName}`,
            JSON.stringify([...(Array.isArray(t.timeline) ? t.timeline : []), ['Just now', msg]])
          ]
        );

        await db.query(
          `INSERT INTO public.department_assignment_history
           (ticket_id, previous_department_id, previous_department, new_department_id, new_department,
            previous_officer_id, previous_officer_name, new_officer_id, new_officer_name,
            reason, policy_source, changed_by_user_id, changed_by_name, changed_by_role)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'manual_reassignment',$11,$12,$13)`,
          [
            t.id, t.department_id || null, t.department || null, newDeptId, newDeptName,
            prevOfficerId, t.officer || null, newOfficerId, newOfficerName,
            reason, req.user.id, req.user.name, req.user.role
          ]
        );

        await ledger(db, t.id, t.hash, msg);
        if (audit) audit(`user:${req.user.id}`, 'COMPLAINT_REASSIGNED', `${t.id}->${newDeptId}/${newOfficerId || 'UNASSIGNED'}`);
        return { ticket: view(upd.rows[0], req.user) };
      });
      if (out.error) return res.status(out.code).json({ ok: false, error: out.error });
      changed();
      return res.json({ ok: true, ticket: out.ticket });
    } catch (err) {
      return handleDbError(res, err, 'Could not reassign complaint.');
    }
  });
}

module.exports = { attachRoutingRoutes };
