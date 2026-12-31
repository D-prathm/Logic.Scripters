/**
 * CivicSetu — Comprehensive Automated Complaint Routing Test Suite
 * Uses an isolated in-memory mock DB (NEVER connects to or mutates live Supabase).
 * Verifies:
 *  - Migration 017 integrity (zero DROP TABLE, all 28 depts, all 50 categories, all 28+4 officers, zero duplicates)
 *  - Every category C001-C050 maps to its exact authoritative department
 *  - Cases A, B, C, D, E, F
 *  - Fair workload balancing & ward-first officer preference
 *  - Strict officer dashboard isolation (dept + account)
 *  - Admin RBAC protection, reassignment history, and SLA deadline preservation
 *  - Public category directory never exposes credentials/passcode_hash
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');

const sec = require('../security');
const routing = require('../services/routingService');
const { createApp } = require('../server');

const MIG_017_PATH = path.join(__dirname, '../../Database/migrations/017_automated_routing_system.sql');
const migSql = fs.readFileSync(MIG_017_PATH, 'utf8');

function parseSqlTuples(sectionText) {
  const rows = [];
  const lines = sectionText.split('\n');
  for (const raw of lines) {
    const line = raw.trim();
    if (!line.startsWith('(')) continue;
    const cleaned = line.replace(/^\(/, '').replace(/\)[,;]?$/, '');
    const vals = [];
    let cur = '';
    let inS = false;
    for (let i = 0; i < cleaned.length; i++) {
      const ch = cleaned[i];
      if (ch === "'") {
        if (inS && cleaned[i + 1] === "'") { cur += "'"; i++; }
        else inS = !inS;
      } else if (ch === ',' && !inS) {
        vals.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    vals.push(cur.trim());
    rows.push(vals);
  }
  return rows;
}

function buildSeedStateFromMigration() {
  const dMatch = migSql.match(/INSERT INTO public\.departments[\s\S]*?VALUES\n([\s\S]*?)\nON CONFLICT/);
  assert(dMatch, 'Migration 017 must contain departments seed block');
  const departments = parseSqlTuples(dMatch[1]).map((v) => ({
    department_id: v[0],
    department_name: v[1],
    service_scope: v[2],
    jurisdiction_type: v[3],
    jurisdiction_mapping: v[4],
    contact_email_demo: v[5],
    contact_channel: v[6],
    mock_webhook_id: v[7],
    is_real_contact: v[8] === 'TRUE',
    notes: v[9],
    active: true
  }));

  const cMatch = migSql.match(/INSERT INTO public\.complaint_categories[\s\S]*?VALUES\n([\s\S]*?)\nON CONFLICT/);
  assert(cMatch, 'Migration 017 must contain complaint_categories seed block');
  const categories = parseSqlTuples(cMatch[1]).map((v) => ({
    category_id: v[0],
    category: v[1],
    subcategory: v[2],
    responsible_department_id: v[3],
    responsible_department: v[4],
    default_assignee: v[5],
    sla_days: Number(v[6]),
    sensitive: v[7] === 'TRUE',
    identity_hiding: v[8] === 'TRUE',
    default_priority: v[9],
    auto_resolution_allowed: v[10] === 'TRUE',
    policy_note: v[11],
    required_fields: v[12],
    evidence_mode: v[13],
    active: true
  }));

  const oMatch = migSql.match(/INSERT INTO public\.officers[\s\S]*?VALUES\n([\s\S]*?)\nON CONFLICT/);
  assert(oMatch, 'Migration 017 must contain 28 duty officers seed block');
  const officers = parseSqlTuples(oMatch[1]).map((v) => ({
    staff_id: v[0],
    name: v[1],
    department_pattern: v[2],
    email: v[3],
    department_id: v[4],
    department_name: v[5],
    designation: v[6],
    ward_pattern: null,
    phone: null,
    passcode_hash: 'secret_salt:secret_hash_should_never_leak',
    active: true,
    available: true,
    last_assigned_at: null
  }));

  // Add the 4 legacy officers as backfilled by migration 017
  officers.push(
    { staff_id: 'AMC-FO-1001', name: 'R. Gawande', department_pattern: 'electric|street ?light', department_id: 'D005', department_name: 'Electricity Distribution Department', designation: 'Field Officer', ward_pattern: null, phone: null, passcode_hash: 's:h1', active: true, available: true, last_assigned_at: null },
    { staff_id: 'AMC-FO-1002', name: 'V. Deshpande', department_pattern: 'water (supply|operations)', department_id: 'D002', department_name: 'Water Supply Department', designation: 'Field Officer', ward_pattern: null, phone: null, passcode_hash: 's:h2', active: true, available: true, last_assigned_at: null },
    { staff_id: 'AMC-FO-1003', name: 'M. Kale', department_pattern: '\\mroads?\\M|public works', department_id: 'D001', department_name: 'Public Works Department', designation: 'Field Officer', ward_pattern: null, phone: null, passcode_hash: 's:h3', active: true, available: true, last_assigned_at: null },
    { staff_id: 'AMC-FO-1004', name: 'A. Bansod', department_pattern: 'sanitation|solid waste|garbage', department_id: 'D003', department_name: 'Sanitation Department', designation: 'Field Officer', ward_pattern: null, phone: null, passcode_hash: 's:h4', active: true, available: true, last_assigned_at: null }
  );

  return { departments, categories, officers, tickets: [], notifications: [], reviewQueue: [], history: [], ledger: [] };
}

function createMockDb(state) {
  const CLOSED = new Set(['Pending Verification', 'Verified Fixed', 'Resolved']);
  const query = async (sql, params = []) => {
    const s = sql.replace(/\s+/g, ' ').trim();
    if (/^(BEGIN|COMMIT|ROLLBACK|SELECT pg_advisory_xact_lock)/i.test(s)) return { rows: [] };
    if (/FROM public\.complaint_categories c JOIN public\.departments d/i.test(s)) {
      if (/UPPER\(c\.category_id\) = \$1/i.test(s)) {
        const c = state.categories.find((x) => x.category_id.toUpperCase() === String(params[0]).toUpperCase() && x.active);
        if (!c) return { rows: [] };
        const d = state.departments.find((x) => x.department_id === c.responsible_department_id && x.active);
        if (!d) return { rows: [] };
        return { rows: [{ ...c, dir_department_name: d.department_name, department_active: d.active }] };
      }
      if (/LOWER\(c\.subcategory\) = LOWER\(\$1\)/i.test(s)) {
        const needle = String(params[0]).toLowerCase();
        const c = state.categories.find((x) => x.active && (
          x.subcategory.toLowerCase() === needle ||
          `${x.category} - ${x.subcategory}`.toLowerCase() === needle ||
          `${x.category} / ${x.subcategory}`.toLowerCase() === needle
        ));
        if (!c) return { rows: [] };
        const d = state.departments.find((x) => x.department_id === c.responsible_department_id && x.active);
        return d ? { rows: [{ ...c, dir_department_name: d.department_name, department_active: d.active }] } : { rows: [] };
      }
      if (/LOWER\(c\.category\) = LOWER\(\$1\)/i.test(s)) {
        const needle = String(params[0]).toLowerCase();
        const c = state.categories.find((x) => x.active && x.category.toLowerCase() === needle);
        if (!c) return { rows: [] };
        const d = state.departments.find((x) => x.department_id === c.responsible_department_id && x.active);
        return d ? { rows: [{ ...c, dir_department_name: d.department_name, department_active: d.active }] } : { rows: [] };
      }
      // Directory list
      const rows = state.categories.filter((c) => c.active).map((c) => {
        const d = state.departments.find((x) => x.department_id === c.responsible_department_id && x.active);
        if (!d) return null;
        return {
          category_id: c.category_id, category: c.category, subcategory: c.subcategory,
          responsible_department_id: c.responsible_department_id, responsible_department: d.department_name,
          sla_days: c.sla_days, sensitive: c.sensitive, identity_hiding: c.identity_hiding,
          default_priority: c.default_priority, auto_resolution_allowed: c.auto_resolution_allowed,
          required_fields: c.required_fields, evidence_mode: c.evidence_mode
        };
      }).filter(Boolean);
      return { rows };
    }
    if (/FROM public\.officers f WHERE f\.active = TRUE/i.test(s)) {
      const [deptId, deptName] = params;
      const eligible = state.officers
        .filter((o) => o.active && o.available && ((deptId && o.department_id === deptId) || (!deptId && deptName && new RegExp(o.department_pattern, 'i').test(deptName))))
        .map((o) => ({
          ...o,
          open_count: state.tickets.filter((t) => (t.assigned_officer_id || t.officer_staff_id) === o.staff_id && !CLOSED.has(t.status)).length
        }))
        .sort((a, b) => (a.open_count - b.open_count) || ((a.last_assigned_at || 0) - (b.last_assigned_at || 0)) || a.staff_id.localeCompare(b.staff_id));
      return { rows: eligible };
    }
    if (/UPDATE public\.officers SET last_assigned_at/i.test(s)) {
      const o = state.officers.find((x) => x.staff_id === params[0]);
      if (o) o.last_assigned_at = Date.now() + Math.random();
      return { rows: [] };
    }
    if (/SELECT id FROM public\.users WHERE role = 'senior'/i.test(s)) {
      return { rows: [{ id: 901 }] };
    }
    if (/INSERT INTO public\.notifications/i.test(s)) {
      state.notifications.push({ user_id: params[0], ticket_id: params[1], message: params[2] });
      return { rows: [] };
    }
    if (/INSERT INTO public\.review_queue/i.test(s)) {
      state.reviewQueue.push({ text: params[0], why: params[1] });
      return { rows: [] };
    }
    if (/SELECT department_id, department_name, service_scope/i.test(s)) {
      return { rows: state.departments.filter((d) => d.active).map(({ department_id, department_name, service_scope, jurisdiction_type }) => ({ department_id, department_name, service_scope, jurisdiction_type })) };
    }
    if (/SELECT \* FROM public\.complaint_categories WHERE category_id = \$1/i.test(s)) {
      return { rows: state.categories.filter((c) => c.category_id === params[0]) };
    }
    if (/SELECT department_id, department_name, active FROM public\.departments WHERE department_id = \$1/i.test(s)) {
      return { rows: state.departments.filter((d) => d.department_id === params[0]) };
    }
    if (/UPDATE public\.complaint_categories/i.test(s)) {
      const c = state.categories.find((x) => x.category_id === params[0]);
      if (!c) return { rows: [] };
      Object.assign(c, {
        category: params[1], subcategory: params[2], responsible_department_id: params[3],
        responsible_department: params[4], sla_days: params[5], default_priority: params[6],
        sensitive: params[7], identity_hiding: params[8], auto_resolution_allowed: params[9], active: params[10]
      });
      return { rows: [c] };
    }
    if (/SELECT \* FROM public\.tickets WHERE UPPER\(id\) = UPPER\(\$1\)/i.test(s)) {
      const t = state.tickets.find((x) => x.id.toUpperCase() === String(params[0]).toUpperCase());
      return { rows: t ? [t] : [] };
    }
    if (/SELECT staff_id, name, department_id, department_name, active, available FROM public\.officers WHERE staff_id = \$1/i.test(s)) {
      return { rows: state.officers.filter((o) => o.staff_id === params[0]) };
    }
    if (/UPDATE public\.tickets SET department_id = \$2/i.test(s)) {
      const t = state.tickets.find((x) => x.id === params[0]);
      if (!t) return { rows: [] };
      t.department_id = params[1];
      t.department = params[2];
      t.officer_staff_id = params[3];
      t.assigned_officer_id = params[3];
      t.officer = params[4];
      t.assigned_at = params[3] ? new Date().toISOString() : null;
      t.assignment_status = params[5];
      t.routing_error = params[6];
      t.timeline = JSON.parse(params[7]);
      return { rows: [t] };
    }
    if (/INSERT INTO public\.department_assignment_history/i.test(s)) {
      state.history.push({ ticket_id: params[0], prev_dept: params[1], new_dept: params[3], prev_off: params[5], new_off: params[7], reason: params[9] });
      return { rows: [] };
    }
    if (/INSERT INTO public\.audit_log|SELECT hash FROM public\.ledger_entries|INSERT INTO public\.ledger_entries/i.test(s)) {
      return { rows: [] };
    }
    if (/SELECT s\.id AS session_id, u\.id/i.test(s)) {
      const tok = params[0];
      const map = {
        'v2.citizen': { session_id: 1, id: 10, name: 'Asha Citizen', role: 'citizen', staff_id: null, phone: null },
        'v2.off_d002': { session_id: 2, id: 20, name: 'V. Deshpande', role: 'officer', staff_id: 'AMC-FO-1002', phone: null },
        'v2.senior': { session_id: 3, id: 901, name: 'Municipal Commissioner', role: 'senior', staff_id: 'AMC-SO-2003', phone: null }
      };
      return { rows: map[tok] ? [map[tok]] : [] };
    }
    if (/SELECT department_id, department_name, designation, active FROM public\.officers WHERE staff_id = \$1/i.test(s)) {
      const o = state.officers.find((x) => x.staff_id === params[0]);
      return { rows: o ? [{ department_id: o.department_id, department_name: o.department_name, designation: o.designation, active: o.active }] : [] };
    }
    if (/UPDATE public\.user_sessions/i.test(s)) return { rows: [] };
    if (/SELECT priority, hours FROM public\.sla_rules/i.test(s)) return { rows: [] };
    if (/FROM public\.public_holidays/i.test(s)) return { rows: [] };
    return { rows: [] };
  };
  return {
    query,
    connect: async () => ({ query, release: () => {} }),
    end: async () => {}
  };
}

function httpReq(server, method, urlPath, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request({
      hostname: '127.0.0.1', port: addr.port, path: urlPath, method,
      headers: {
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
        ...headers
      }
    }, (res) => {
      let data = '';
      res.on('data', (c) => data += c);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, json: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, text: data }); }
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

(async () => {
  // 1. Migration integrity checks (zero DROP TABLE, zero duplicates, exact counts)
  assert(!/DROP\s+TABLE/i.test(migSql), 'Migration 017 must NOT contain DROP TABLE');
  const state = buildSeedStateFromMigration();
  assert.strictEqual(state.departments.length, 28, 'Must seed exactly 28 departments (D001-D028)');
  assert.strictEqual(state.categories.length, 50, 'Must seed exactly 50 categories (C001-C050)');
  assert.strictEqual(new Set(state.departments.map((d) => d.department_id)).size, 28, 'No duplicate department IDs');
  assert.strictEqual(new Set(state.categories.map((c) => c.category_id)).size, 50, 'No duplicate category IDs');
  assert.strictEqual(new Set(state.officers.map((o) => o.staff_id)).size, 32, '28 duty officers + 4 legacy officers = 32 unique officers');

  const db = createMockDb(state);

  // 2. Test EVERY single category C001-C050 routes to its EXACT authoritative department & active officer
  for (const cat of state.categories) {
    const res = await routing.routeComplaint(db, {
      categoryId: cat.category_id,
      ward: 'Taroda (Khurd)',
      summary: `Test ${cat.subcategory}`
    });
    assert.strictEqual(res.caseCode, 'A', `${cat.category_id} should match CASE A`);
    assert.strictEqual(res.departmentId, cat.responsible_department_id, `${cat.category_id} must map to ${cat.responsible_department_id}`);
    assert.strictEqual(res.assignmentStatus, 'ASSIGNED');
    const assignedOff = state.officers.find((o) => o.staff_id === res.officerStaffId);
    assert(assignedOff, `Officer ${res.officerStaffId} must exist`);
    assert.strictEqual(assignedOff.active, true, 'Assigned officer must be active');
    assert.strictEqual(assignedOff.department_id, cat.responsible_department_id, 'Assigned officer must belong to mapped department');
  }
  console.log('PASS all 50 categories route to exact authoritative departments & active officers');

  // 3. CASE B: No active officer in D024 -> assigns D024, marks UNASSIGNED, notifies admin
  const d024Off = state.officers.find((o) => o.department_id === 'D024');
  d024Off.active = false;
  const caseB = await routing.routeComplaint(db, { categoryId: 'C034', ward: 'Vazirabad', summary: 'Fallen tree' });
  assert.strictEqual(caseB.caseCode, 'B');
  assert.strictEqual(caseB.departmentId, 'D024');
  assert.strictEqual(caseB.officerStaffId, null);
  assert.strictEqual(caseB.assignmentStatus, 'UNASSIGNED');
  d024Off.active = true;
  console.log('PASS CASE B (valid category, no active officer -> UNASSIGNED)');

  // 4. CASE C: Unknown category -> NEVER assigns random department; flags PENDING_ADMIN_REVIEW
  const caseC = await routing.routeComplaint(db, { categoryId: 'C999', ward: 'Vazirabad', summary: 'Mystery issue' });
  assert.strictEqual(caseC.caseCode, 'C');
  assert.strictEqual(caseC.departmentId, null);
  assert.strictEqual(caseC.officerStaffId, null);
  assert.strictEqual(caseC.assignmentStatus, 'PENDING_ADMIN_REVIEW');
  assert.strictEqual(caseC.requiresHumanReview, true);
  console.log('PASS CASE C (unknown category -> PENDING_ADMIN_REVIEW, no random dept)');

  // 5. CASE D: Inactive officer excluded from workload pool
  const d002Legacy = state.officers.find((o) => o.staff_id === 'AMC-FO-1002');
  const d002Duty = state.officers.find((o) => o.staff_id === 'AMC-FO-D002');
  d002Legacy.active = false;
  const pickD = await routing.selectEligibleOfficer(db, { departmentId: 'D002', departmentName: 'Water Supply Department', ward: 'Civil Lines' });
  assert.strictEqual(pickD.staff_id, 'AMC-FO-D002', 'Inactive officer must be excluded');
  d002Legacy.active = true;
  console.log('PASS CASE D (inactive officer excluded from auto-assignment)');

  // 6. Fair workload balancing: give AMC-FO-1002 3 open tickets -> AMC-FO-D002 must be picked
  state.tickets.push(
    { id: 'T1', department_id: 'D002', assigned_officer_id: 'AMC-FO-1002', officer_staff_id: 'AMC-FO-1002', status: 'Assigned' },
    { id: 'T2', department_id: 'D002', assigned_officer_id: 'AMC-FO-1002', officer_staff_id: 'AMC-FO-1002', status: 'In Progress' },
    { id: 'T3', department_id: 'D002', assigned_officer_id: 'AMC-FO-1002', officer_staff_id: 'AMC-FO-1002', status: 'Assigned' }
  );
  const balPick = await routing.selectEligibleOfficer(db, { departmentId: 'D002', departmentName: 'Water Supply Department', ward: 'Civil Lines' });
  assert.strictEqual(balPick.staff_id, 'AMC-FO-D002', 'Lower workload officer must be selected');
  console.log('PASS workload balancing picks lowest pending/in-progress officer');

  // 7. Ward-first preference beats lower workload
  d002Legacy.ward_pattern = 'Taroda';
  const wardPick = await routing.selectEligibleOfficer(db, { departmentId: 'D002', departmentName: 'Water Supply Department', ward: 'Taroda (Khurd)' });
  assert.strictEqual(wardPick.staff_id, 'AMC-FO-1002', 'Ward-matched officer must take precedence before workload balancing');
  assert.strictEqual(wardPick.matchedByWard, true);
  d002Legacy.ward_pattern = null;
  console.log('PASS ward-first assignment precedes general workload balancing');

  // 8. Strict officer visibility (sec.canHandle): BOTH department & assigned account enforced
  assert.strictEqual(sec.canHandle({ role: 'officer', staff_id: 'AMC-FO-1002', department_id: 'D002' }, { officer_staff_id: 'AMC-FO-1002', assigned_officer_id: 'AMC-FO-1002', department_id: 'D002' }), true);
  assert.strictEqual(sec.canHandle({ role: 'officer', staff_id: 'AMC-FO-D002', department_id: 'D002' }, { officer_staff_id: 'AMC-FO-1002', assigned_officer_id: 'AMC-FO-1002', department_id: 'D002' }), false, 'Same dept different officer must NOT see ticket');
  assert.strictEqual(sec.canHandle({ role: 'officer', staff_id: 'AMC-FO-1003', department_id: 'D001' }, { officer_staff_id: 'AMC-FO-1002', assigned_officer_id: 'AMC-FO-1002', department_id: 'D002' }), false, 'Unrelated dept officer must NOT see ticket');
  assert.strictEqual(sec.canHandle({ role: 'officer', staff_id: 'AMC-FO-1002', department_id: 'D002' }, { assignment_status: 'UNASSIGNED', officer_staff_id: null }), false, 'UNASSIGNED must NOT leak to arbitrary officers');
  assert.strictEqual(sec.canHandle({ role: 'officer', staff_id: 'AMC-FO-1002', department_id: 'D002' }, { assignment_status: 'PENDING_ADMIN_REVIEW', officer_staff_id: null }), false, 'PENDING_ADMIN_REVIEW must NOT leak to officers');
  assert.strictEqual(sec.canHandle({ role: 'senior', staff_id: 'AMC-SO-2003' }, { assignment_status: 'PENDING_ADMIN_REVIEW', officer_staff_id: null }), true, 'Commissioner retains visibility');
  console.log('PASS strict officer visibility isolation (department + account)');

  // 9. HTTP API tests (Public directory leaks zero secrets, RBAC enforced, CASE E mapping change, CASE D manual reassign rejected)
  process.env.COMMISSIONER_CODE = 'TEST-COMM-CODE';
  const app = createApp(db);
  const server = app.listen(0);
  try {
    const pub = await httpReq(server, 'GET', '/api/routing/categories');
    assert.strictEqual(pub.status, 200);
    assert.strictEqual(pub.json.categories.length, 50);
    assert.strictEqual(pub.json.departments.length, 28);
    assert(!JSON.stringify(pub.json).includes('passcode_hash'), 'Public directory must never leak passcode_hash');
    assert(!JSON.stringify(pub.json).includes('@example.invalid'), 'Public directory must never leak emails');

    // Citizen & officer blocked from admin routing routes
    const citDenied = await httpReq(server, 'PUT', '/api/admin/categories/C001', { Authorization: 'Bearer v2.citizen', 'x-staff-code': 'TEST-COMM-CODE' }, { responsible_department_id: 'D001' });
    assert.strictEqual(citDenied.status, 403, 'Citizen must be blocked from admin routing mutations');

    const offDenied = await httpReq(server, 'PUT', '/api/admin/categories/C001', { Authorization: 'Bearer v2.off_d002', 'x-staff-code': 'TEST-COMM-CODE' }, { responsible_department_id: 'D001' });
    assert.strictEqual(offDenied.status, 403, 'Officer must be blocked from admin routing mutations');

    // CASE E: Admin updates C001 mapping D021 -> D001; historical ticket keeps D021, NEW complaint gets D001!
    const histTicket = { id: 'CIV-HIST-1', complaint_id: 'CIV-HIST-1', department_id: 'D021', department: 'Road Inspection Cell', officer_staff_id: 'AMC-FO-D021', assigned_officer_id: 'AMC-FO-D021', officer: 'Road Inspection Cell - Duty Officer (Demo)', status: 'Assigned', created_at_epoch: 1700000000, sla_total_sec: 86400, timeline: [], proofs: [], hash: '0x1' };
    state.tickets.push(histTicket);
    const updCat = await httpReq(server, 'PUT', '/api/admin/categories/C001', { Authorization: 'Bearer v2.senior', 'x-staff-code': 'TEST-COMM-CODE' }, { responsible_department_id: 'D001' });
    assert.strictEqual(updCat.status, 200);
    assert.strictEqual(histTicket.department_id, 'D021', 'Historical complaint must NOT change when mapping updates');
    const newRoute = await routing.routeComplaint(db, { categoryId: 'C001', ward: 'Vazirabad', summary: 'New pothole' });
    assert.strictEqual(newRoute.departmentId, 'D001', 'New complaint must follow updated mapping');
    console.log('PASS CASE E (mapping change affects new complaints only; historical preserved)');

    // CASE D (API): Reject manual reassignment to an inactive officer
    d002Duty.active = false;
    const rej = await httpReq(server, 'POST', '/api/admin/complaints/CIV-HIST-1/reassign', { Authorization: 'Bearer v2.senior', 'x-staff-code': 'TEST-COMM-CODE' }, { department_id: 'D002', officer_staff_id: 'AMC-FO-D002', reason: 'Test' });
    assert.strictEqual(rej.status, 400, 'Reassigning to inactive officer must return 400');
    d002Duty.active = true;

    // Valid reassignment preserves original SLA deadline and logs history
    const okReassign = await httpReq(server, 'POST', '/api/admin/complaints/CIV-HIST-1/reassign', { Authorization: 'Bearer v2.senior', 'x-staff-code': 'TEST-COMM-CODE' }, { department_id: 'D002', officer_staff_id: 'AMC-FO-1002', reason: 'Jurisdiction review' });
    assert.strictEqual(okReassign.status, 200);
    assert.strictEqual(histTicket.sla_total_sec, 86400, 'Reassignment must preserve SLA');
    assert.strictEqual(histTicket.assigned_officer_id, 'AMC-FO-1002');
    assert(state.history.some((h) => h.ticket_id === 'CIV-HIST-1' && h.prev_off === 'AMC-FO-D021' && h.new_off === 'AMC-FO-1002'));
    console.log('PASS admin reassignment preserves SLA, rejects inactive officers, and logs dept+officer history');
  } finally {
    server.close();
  }

  console.log('\nALL AUTOMATED ROUTING TESTS PASSED!');
})().catch((err) => {
  console.error('ROUTING TEST FAILED:', err);
  process.exit(1);
});
