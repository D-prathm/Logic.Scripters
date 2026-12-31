// Needs a disposable database: TEST_DATABASE_URL=postgres://... node test/assignment.test.js
const assert = require('assert');
if (!process.env.TEST_DATABASE_URL) { console.log('SKIP assignment (no TEST_DATABASE_URL)'); process.exit(0); }
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
const { pool } = require('../db');
const { initDatabase } = require('../initDb');
const add = (id, dept) => pool.query(`INSERT INTO public.tickets (id,complaint_id,hash,summary,original_text,department,officer,ward,priority,status,sla_total_sec,orig_sla,created_at_epoch,assigned_at_epoch)
  VALUES ($1,$1,'h','s','s',$2,'x','w','Medium','Assigned',1,1,1,1) RETURNING officer_staff_id`, [id, dept]).then(r => r.rows[0].officer_staff_id);
(async () => {
  await initDatabase({ closePool: false }); await initDatabase({ closePool: false });
  await pool.query(`INSERT INTO public.officers (staff_id,name,department_pattern) VALUES ('T-2','Second','water (supply|operations)')`);
  const got = await Promise.all([1,2,3,4,5,6].map(i => add('W' + i, 'Water Supply')));
  assert.strictEqual(got.filter(x => x === 'T-2').length, 3, 'concurrent load is balanced');
  assert(got.every(x => ['T-2','AMC-FO-1002'].includes(x)), 'right department');
  await pool.query(`UPDATE public.officers SET active=FALSE WHERE staff_id IN ('T-2','AMC-FO-1002')`);
  assert.strictEqual(await add('W7', 'Water Supply'), null, 'inactive excluded, kept unassigned');
  await pool.query(`UPDATE public.tickets SET department='Roads' WHERE id='W7'`);
  const h = await pool.query(`SELECT new_staff_id FROM public.officer_assignment_history WHERE ticket_id='W7' ORDER BY id`);
  assert.deepStrictEqual(h.rows.map(r => r.new_staff_id), [null, 'AMC-FO-1003']);
  console.log('PASS assignment'); await pool.end();
})().catch(e => { console.error(e); process.exit(1); });
