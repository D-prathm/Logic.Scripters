const crypto = require('crypto');

const STAFF = {
  'AMC-FO-1001': { role: 'officer', name: 'R. Gawande' },
  'AMC-FO-1002': { role: 'officer', name: 'V. Deshpande' },
  'AMC-FO-1003': { role: 'officer', name: 'M. Kale' },
  'AMC-FO-1004': { role: 'officer', name: 'A. Bansod' },
  'AMC-SO-2001': { role: 'senior', name: 'Executive Engineer' },
  'AMC-SO-2002': { role: 'senior', name: 'Deputy Municipal Commissioner' },
  'AMC-SO-2003': { role: 'senior', name: 'Municipal Commissioner' }
};
const OFFICER_FOR = { 'Electricity & Streetlights': 'R. Gawande', 'Water Supply': 'V. Deshpande', 'Roads': 'M. Kale', 'Sanitation': 'A. Bansod', 'Roads & Infrastructure': 'M. Kale', 'Sanitation & Waste': 'A. Bansod' };

// Verified department membership, keyed by the authenticated staff ID (never by client input).
const DEPARTMENTS = { 'AMC-FO-1001': /electric|street ?light/i, 'AMC-FO-1002': /water (supply|operations)/i, 'AMC-FO-1003': /\broads?\b|public works/i, 'AMC-FO-1004': /sanitation|solid waste|garbage/i };
function canHandle(u, t) {
  if (u.role === 'senior') return true;
  if (u.role !== 'officer') return false;
  const assignedId = t.assigned_officer_id || t.officer_staff_id;
  if (assignedId) {
    // Strict officer isolation: complaint must be assigned to BOTH this officer account AND their department
    if (assignedId !== u.staff_id) return false;
    if (u.department_id && t.department_id && u.department_id !== t.department_id) return false;
    return true;
  }
  // Never expose UNASSIGNED or PENDING_ADMIN_REVIEW tickets to arbitrary officers
  if (t.assignment_status === 'UNASSIGNED' || t.assignment_status === 'PENDING_ADMIN_REVIEW') return false;
  // Legacy fallback only for old tickets created before officer assignment columns existed
  return t.officer === u.name || Boolean(DEPARTMENTS[u.staff_id]?.test(t.department || ''));
}

const hashPasscode = (pw, salt = crypto.randomBytes(16).toString('hex')) => `${salt}:${crypto.scryptSync(pw, salt, 32).toString('hex')}`;
function checkPasscode(id, pw, stored) {
  let all = {};
  try { all = JSON.parse(process.env.STAFF_PASSCODES || '{}'); } catch { console.error('STAFF_PASSCODES is not valid JSON.'); }
  const [salt, want] = String(stored || all[id] || '').split(':');
  if (!STAFF[id] || !salt || !want) return false;
  const got = hashPasscode(String(pw || '').replace(/[\s-]/g, '').toUpperCase(), salt).split(':')[1];
  return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

// In-memory limiter: counts attempts per IP inside a time window.
function limiter(max, ms, failuresOnly) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    let h = hits.get(req.ip);
    if (!h || h.until < now) hits.set(req.ip, h = { n: 0, until: now + ms });
    if (h.n >= max) return res.status(429).json({ ok: false, error: 'Too many attempts. Try again later.' });
    if (failuresOnly) res.on('finish', () => { if (res.statusCode === 401 || res.statusCode === 403) h.n++; });
    else h.n++;
    next();
  };
}

// Constant-time string comparison (prevents timing side-channel leaks on staff/admin codes).
function safeEqual(a, b) {
  const s1 = String(a ?? '');
  const s2 = String(b ?? '');
  if (!s1 || !s2) return false;
  const b1 = Buffer.from(s1, 'utf8');
  const b2 = Buffer.from(s2, 'utf8');
  if (b1.length !== b2.length) return false;
  return crypto.timingSafeEqual(b1, b2);
}

// Per-account (staff_id) failed-login cooldown to block distributed brute-force across IPs.
function accountLimiter(max, ms) {
  const hits = new Map();
  return (req, res, next) => {
    const rawKey = String(req.body?.staff_id || '').trim().toUpperCase();
    if (!rawKey) return next();
    const now = Date.now();
    let h = hits.get(rawKey);
    if (!h || h.until < now) hits.set(rawKey, h = { n: 0, until: now + ms });
    if (h.n >= max) return res.status(429).json({ ok: false, error: 'Too many failed attempts for this account. Try again later.' });
    res.on('finish', () => {
      if (res.statusCode === 401 || res.statusCode === 403) h.n++;
      else if (res.statusCode === 200) hits.delete(rawKey);
    });
    next();
  };
}

// Verify true binary magic bytes (not just data-URI MIME label) for JPEG, PNG, and WebP.
function hasValidImageMagic(mime, b64) {
  try {
    const buf = Buffer.from(String(b64 || '').slice(0, 32), 'base64');
    if (mime === 'jpeg') return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    if (mime === 'png') return buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a;
    if (mime === 'webp') return buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
    return false;
  } catch {
    return false;
  }
}

const newToken = () => 'v2.' + crypto.randomBytes(32).toString('hex');
const text = (v, max = 500) => String(v ?? '').replace(/</g, '‹').replace(/>/g, '›').trim().slice(0, max);
const PHOTO = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+=*)$/;
const photos = list => (Array.isArray(list) ? list : []).filter(p => {
  if (!p || typeof p.url !== 'string' || p.url.length >= 3e6) return false;
  const m = PHOTO.exec(p.url);
  return Boolean(m && hasValidImageMagic(m[1], m[2]));
}).slice(0, 5).map(p => ({ url: p.url, hash: /^[a-f0-9]{8,64}$/i.test(p.hash) ? p.hash : crypto.createHash('sha256').update(p.url).digest('hex') }));
// Defuses markup already stored in the database.
function clean(v, key) {
  if (Array.isArray(v)) return v.map(x => clean(x));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x, k)]));
  if (typeof v !== 'string') return v;
  if (key === 'url') return PHOTO.test(v) ? v : '';
  if (key === 'id' || key === 'complaintId' || key === 'hash') return v.replace(/[^\w.\-…]/g, '');
  return v.replace(/</g, '‹').replace(/>/g, '›');
}

module.exports = { canHandle, STAFF, OFFICER_FOR, hashPasscode, checkPasscode, safeEqual, limiter, accountLimiter, hasValidImageMagic, newToken, text, photos, clean };
