// Usage: node add-officer.js AMC-FO-1005 "Name" "water (supply|operations)" PASSCODE
const { pool } = require('./db');
const { hashPasscode } = require('./security');
const [id, name, pattern, pass] = process.argv.slice(2);
if (!pass) { console.error('Need: staff_id name department_pattern passcode'); process.exit(1); }
pool.query(`INSERT INTO public.officers (staff_id,name,department_pattern,passcode_hash) VALUES ($1,$2,$3,$4)
  ON CONFLICT (staff_id) DO UPDATE SET name=$2, department_pattern=$3, passcode_hash=$4`,
  [id.toUpperCase(), name, pattern, hashPasscode(pass.replace(/[\s-]/g, '').toUpperCase())])
  .then(() => console.log('Saved', id)).finally(() => pool.end());
