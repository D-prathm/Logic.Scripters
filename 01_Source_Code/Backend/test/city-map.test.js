/**
 * CivicSetu — City-Wide Public Civic Map & Privacy Verification Suite
 * Tests with 3 separate citizens (A, B, C) in different wards + private/protected/unmoderated tickets:
 *  1. Citizen A sees eligible public complaints submitted by Citizens B & C on GET /api/map/complaints
 *  2. Private (is_public_community=false), sensitive (identity_protected=true), Rejected, & PENDING_ADMIN_REVIEW excluded
 *  3. Zero PII leaked (no reporter_user_id, reporter_name, reporter_phone, original_text, proofs, res_proof, request_key, hash)
 *  4. GPS coordinates are generalized to 3 decimals (~110m grid), never exact private home coordinates
 *  5. Status, category, and ward filters work accurately
 *  6. Complaint Tracking (/api/state & /api/complaints/:id) STILL returns ONLY Citizen A's own complaints
 *  7. Unauthenticated requests return 401
 */
const assert = require('assert');
const http = require('http');
const { createApp } = require('../server');

function req(server, urlPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({
      hostname: '127.0.0.1', port: server.address().port, path: urlPath, method: 'GET', headers
    }, (res) => {
      let data = '';
      res.on('data', (c) => data += c);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, json: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, text: data }); }
      });
    });
    r.on('error', reject);
    r.end();
  });
}

(async () => {
  console.log('\n=== CivicSetu City-Wide Civic Map & Privacy Test Suite ===\n');

  const tickets = [
    {
      id: 'CIV-MAP-A', complaint_id: 'CIV-MAP-A', reporter_user_id: 1, reporter_name: 'Asha Secret', reporter_phone: '9800000001',
      summary: 'Pothole near main bus stand', original_text: 'My house #12 private note', category: 'Potholes / damaged roads', department: 'Road Inspection Cell',
      ward: 'Ward 1 — Taroda (Khurd)', priority: 'High', status: 'Assigned', gps: { lat: 19.164789, lng: 77.302654 },
      is_public_community: true, identity_protected: false, assignment_status: 'ASSIGNED', proofs: [{ url: 'data:image/png;base64,secret' }],
      created_at: '2026-12-20T08:00:00Z', created_at_epoch: 1797753600, sla_total_sec: 86400, timeline: [], hash: '0xsecretA'
    },
    {
      id: 'CIV-MAP-B', complaint_id: 'CIV-MAP-B', reporter_user_id: 2, reporter_name: 'Baban Secret', reporter_phone: '9800000002',
      summary: 'Water pipe burst on lane 3', original_text: 'Call me at home', category: 'Pipeline leakage', department: 'Water Operations Cell',
      ward: 'Ward 5 — Bhagyanagar', priority: 'Critical', status: 'In Progress', gps: { lat: 19.151432, lng: 77.315876 },
      is_public_community: true, identity_protected: false, assignment_status: 'ASSIGNED', proofs: [{ url: 'data:image/png;base64,secretB' }],
      created_at: '2026-12-21T08:00:00Z', created_at_epoch: 1797840000, sla_total_sec: 86400, timeline: [], hash: '0xsecretB'
    },
    {
      id: 'CIV-MAP-C', complaint_id: 'CIV-MAP-C', reporter_user_id: 3, reporter_name: 'Chitra Secret', reporter_phone: '9800000003',
      summary: 'Broken streetlight fixed', original_text: 'Near shop', category: 'Streetlight not working', department: 'Electricity Distribution Department',
      ward: 'Ward 8 — Shivaji Nagar', priority: 'Medium', status: 'Verified Fixed', gps: { lat: 19.190123, lng: 77.326789 },
      is_public_community: true, identity_protected: false, assignment_status: 'ASSIGNED', proofs: [],
      created_at: '2026-12-22T08:00:00Z', created_at_epoch: 1797926400, sla_total_sec: 86400, timeline: [], hash: '0xsecretC'
    },
    // MUST BE HIDDEN: sensitive / identity_protected
    {
      id: 'CIV-PRIV-1', complaint_id: 'CIV-PRIV-1', reporter_user_id: 2, reporter_name: 'Hidden Name', reporter_phone: '9800000099',
      summary: 'Sensitive confidential issue', original_text: 'Confidential', category: 'Women safety', department: 'District Women Support Cell',
      ward: 'Ward 5 — Bhagyanagar', priority: 'Critical', status: 'Assigned', gps: { lat: 19.152, lng: 77.316 },
      is_public_community: true, identity_protected: true, assignment_status: 'ASSIGNED', proofs: [],
      created_at: '2026-12-23T08:00:00Z', created_at_epoch: 1798012800, sla_total_sec: 86400, timeline: [], hash: '0xpriv1'
    },
    // MUST BE HIDDEN: is_public_community = false
    {
      id: 'CIV-PRIV-2', complaint_id: 'CIV-PRIV-2', reporter_user_id: 3, reporter_name: 'Private Name', reporter_phone: '9800000088',
      summary: 'Private non-public issue', original_text: 'Private', category: 'General', department: 'Municipal Administration',
      ward: 'Ward 8 — Shivaji Nagar', priority: 'Low', status: 'Assigned', gps: { lat: 19.191, lng: 77.327 },
      is_public_community: false, identity_protected: false, assignment_status: 'ASSIGNED', proofs: [],
      created_at: '2026-12-23T09:00:00Z', created_at_epoch: 1798016400, sla_total_sec: 86400, timeline: [], hash: '0xpriv2'
    },
    // MUST BE HIDDEN: PENDING_ADMIN_REVIEW (unmoderated)
    {
      id: 'CIV-PRIV-3', complaint_id: 'CIV-PRIV-3', reporter_user_id: 3, reporter_name: 'Flagged Name', reporter_phone: '9800000077',
      summary: 'Unmoderated flagged complaint', original_text: 'Unmoderated', category: 'Unknown', department: 'Pending Admin Review',
      ward: 'Ward 8 — Shivaji Nagar', priority: 'Medium', status: 'Pending Review', gps: null,
      is_public_community: true, identity_protected: false, assignment_status: 'PENDING_ADMIN_REVIEW', proofs: [],
      created_at: '2026-12-23T10:00:00Z', created_at_epoch: 1798020000, sla_total_sec: 86400, timeline: [], hash: '0xpriv3'
    }
  ];

  const mockPool = {
    query: async (rawSql, params = []) => {
      const s = rawSql.replace(/\s+/g, ' ').trim();
      if (/SELECT s\.id AS session_id, u\.id/i.test(s)) {
        const users = {
          'v2.citA': { session_id: 1, id: 1, name: 'Asha Secret', role: 'citizen', staff_id: null, phone: null },
          'v2.citB': { session_id: 2, id: 2, name: 'Baban Secret', role: 'citizen', staff_id: null, phone: null }
        };
        return { rows: users[params[0]] ? [users[params[0]]] : [] };
      }
      if (/FROM public\.tickets WHERE archived_at IS NULL AND COALESCE\(is_public_community, TRUE\) = TRUE/i.test(s)) {
        return {
          rows: tickets.filter((t) =>
            !t.archived_at &&
            t.is_public_community !== false &&
            !t.identity_protected &&
            t.assignment_status !== 'PENDING_ADMIN_REVIEW' &&
            !['Rejected', 'Hidden', 'Draft'].includes(t.status)
          )
        };
      }
      if (/SELECT \* FROM public\.tickets WHERE archived_at IS NULL ORDER BY/i.test(s)) {
        return { rows: tickets };
      }
      if (/FROM public\.tickets WHERE UPPER\(id\) = UPPER\(\$1\)/i.test(s)) {
        const t = tickets.find((x) => x.id.toUpperCase() === String(params[0]).toUpperCase());
        return { rows: t ? [t] : [] };
      }
      return { rows: [] };
    },
    connect: async () => ({ query: async () => ({ rows: [] }), release: () => {} })
  };

  const server = createApp(mockPool).listen(0);
  try {
    // 1. Unauthenticated access rejected
    assert.strictEqual((await req(server, '/api/map/complaints')).status, 401);
    console.log('  [PASS] MAP 01: Unauthenticated request rejected (401)');

    // 2. Citizen A sees eligible public complaints from Citizens A, B, AND C
    const all = await req(server, '/api/map/complaints', { Authorization: 'Bearer v2.citA' });
    assert.strictEqual(all.status, 200);
    const ids = all.json.complaints.map((c) => c.id).sort();
    assert.deepStrictEqual(ids, ['CIV-MAP-A', 'CIV-MAP-B', 'CIV-MAP-C'], 'City-wide map must include A, B, C and exclude all 3 private/unmoderated rows');
    console.log('  [PASS] MAP 02: Citizen A sees public complaints from A, B, and C (private/unmoderated excluded)');

    // 3. Zero PII leaked & GPS generalized to ~110m (3 decimals)
    const raw = JSON.stringify(all.json);
    for (const forbidden of ['Asha Secret', 'Baban Secret', 'Chitra Secret', '9800000001', '9800000002', '9800000003', 'reporter_user_id', 'reporterName', 'reporterPhone', 'originalText', 'private note', 'secretB', '0xsecretA', 'proofs']) {
      assert(!raw.includes(forbidden), `Map API MUST NOT expose "${forbidden}"`);
    }
    const bItem = all.json.complaints.find((c) => c.id === 'CIV-MAP-B');
    assert.strictEqual(bItem.gps.lat, 19.151, 'GPS lat must be rounded to 3 decimals (~110m)');
    assert.strictEqual(bItem.gps.lng, 77.316, 'GPS lng must be rounded to 3 decimals (~110m)');
    assert.strictEqual(bItem.approxGps, true);
    console.log('  [PASS] MAP 03: Zero PII leaked and GPS generalized to 3 decimals (~110m grid)');

    // 4. Status, category, and ward filters
    const pending = await req(server, '/api/map/complaints?status=pending', { Authorization: 'Bearer v2.citA' });
    assert.deepStrictEqual(pending.json.complaints.map((c) => c.id), ['CIV-MAP-A']);
    const inProg = await req(server, '/api/map/complaints?status=in_progress', { Authorization: 'Bearer v2.citA' });
    assert.deepStrictEqual(inProg.json.complaints.map((c) => c.id), ['CIV-MAP-B']);
    const resolved = await req(server, '/api/map/complaints?status=resolved', { Authorization: 'Bearer v2.citA' });
    assert.deepStrictEqual(resolved.json.complaints.map((c) => c.id), ['CIV-MAP-C']);
    const water = await req(server, '/api/map/complaints?category=water', { Authorization: 'Bearer v2.citA' });
    assert.deepStrictEqual(water.json.complaints.map((c) => c.id), ['CIV-MAP-B']);
    const ward8 = await req(server, '/api/map/complaints?ward=Shivaji', { Authorization: 'Bearer v2.citA' });
    assert.deepStrictEqual(ward8.json.complaints.map((c) => c.id), ['CIV-MAP-C']);
    console.log('  [PASS] MAP 04: Status, category, and ward filters all verified');

    // 5. Personal Complaint Tracking STILL returns ONLY Citizen A's own complaints
    const trackState = await req(server, '/api/state', { Authorization: 'Bearer v2.citA' });
    assert.strictEqual(trackState.status, 200);
    assert.deepStrictEqual(trackState.json.tickets.map((t) => t.id), ['CIV-MAP-A'], 'Personal tracking must ONLY contain Citizen A complaints');
    assert.strictEqual((await req(server, '/api/complaints/CIV-MAP-B', { Authorization: 'Bearer v2.citA' })).status, 404, 'Citizen A must NOT access Citizen B private complaint detail');
    console.log('  [PASS] MAP 05: Complaint Tracking strictly isolated to authenticated citizen');

    console.log('\nALL CITY-WIDE CIVIC MAP TESTS PASSED!\n');
  } finally {
    server.close();
  }
})().catch((e) => {
  console.error('CITY MAP TEST FAILED:', e);
  process.exit(1);
});
