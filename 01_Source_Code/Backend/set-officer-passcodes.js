// Generate/reissue passcodes for all 28 CivicSetu demo duty officers (D001-D028).
// Run from the backend folder: node set-officer-passcodes.js
// This intentionally resets any existing passcodes for these 28 demo accounts.
const crypto = require('crypto');
const { pool } = require('./db');
const { hashPasscode } = require('./security');

(async () => {
  try {
    const { rows } = await pool.query(
      `SELECT staff_id FROM public.officers
       WHERE staff_id ~ '^AMC-FO-D(00[1-9]|0[12][0-9]|028)$'
       ORDER BY staff_id`
    );

    const expected = Array.from({ length: 28 }, (_, i) => `AMC-FO-D${String(i + 1).padStart(3, '0')}`);
    const found = new Set(rows.map(r => r.staff_id));
    const missing = expected.filter(id => !found.has(id));
    if (missing.length) {
      throw new Error(`Expected all 28 demo officers in public.officers. Missing: ${missing.join(', ')}. Run migration 015_demo_duty_officers.sql first.`);
    }

    console.log('CivicSetu — 28 demo officer credentials');
    console.log('Store these securely. Existing passcodes for these demo accounts are being replaced.\n');
    for (const staff_id of expected) {
      const code = crypto.randomBytes(5).toString('hex').toUpperCase();
      await pool.query(
        'UPDATE public.officers SET passcode_hash=$2 WHERE staff_id=$1',
        [staff_id, hashPasscode(code)]
      );
      console.log(`${staff_id}  ${code}`);
    }
    console.log('\nCompleted: 28 officer passcodes generated and saved as hashes in Supabase.');
  } finally {
    await pool.end();
  }
})().catch(e => { console.error('Could not generate officer passcodes:', e.message); process.exit(1); });
