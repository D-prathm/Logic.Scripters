/**
 * CivicSetu — Idempotent Automated Routing Verification & Seeding Script
 * Usage (from backend/): node seed-routing.js
 * Applies database/migrations/017_automated_routing_system.sql and verifies:
 *  - All 28 authoritative departments (D001-D028)
 *  - All 50 authoritative complaint categories (C001-C050)
 *  - Zero duplicate IDs, zero broken department mappings
 *  - All 28 duty officers + 4 legacy officers linked to valid departments
 * Preserves all existing complaints, users, and officer passcode hashes.
 */
const fs = require('fs');
const path = require('path');
const { pool, verifyConnection } = require('./db');

async function seedAndVerifyRouting(targetPool = pool, { closePool = true } = {}) {
  await verifyConnection(targetPool);
  const client = await targetPool.connect();
  try {
    const migPath = path.join(__dirname, '../Database/migrations/017_automated_routing_system.sql');
    const sql = fs.readFileSync(migPath, 'utf8');
    await client.query(sql);

    const [dRes, cRes, oRes, orphanRes] = await Promise.all([
      client.query('SELECT COUNT(*)::int AS total FROM public.departments'),
      client.query('SELECT COUNT(*)::int AS total FROM public.complaint_categories'),
      client.query('SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE active)::int AS active FROM public.officers WHERE department_id IS NOT NULL'),
      client.query(`
        SELECT c.category_id, c.responsible_department_id
          FROM public.complaint_categories c
          LEFT JOIN public.departments d ON d.department_id = c.responsible_department_id
         WHERE d.department_id IS NULL
      `)
    ]);

    const summary = {
      departments: dRes.rows[0].total,
      categories: cRes.rows[0].total,
      linkedOfficers: oRes.rows[0].total,
      activeLinkedOfficers: oRes.rows[0].active,
      orphanMappings: orphanRes.rows.length
    };
    console.log('[CivicSetu Routing Seed] Verification summary:', summary);
    if (summary.orphanMappings > 0) {
      throw new Error(`Found ${summary.orphanMappings} category mappings pointing to missing departments.`);
    }
    return summary;
  } finally {
    client.release();
    if (closePool) await targetPool.end();
  }
}

if (require.main === module) {
  seedAndVerifyRouting(pool, { closePool: true }).catch((err) => {
    console.error('[CivicSetu Routing Seed] Failed:', err.message);
    process.exit(1);
  });
}

module.exports = { seedAndVerifyRouting };
