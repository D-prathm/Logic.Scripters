/**
 * CivicSetu — Extension 04: Field Verification & Anti-Spoofing API Routes
 */
const sec = require('../security');
const guard = require('../protect');
const evidenceVerifier = require('../services/evidenceVerifier');
const imageRelevanceAI = require('../services/imageRelevanceAI');

function attachEvidenceRoutes(app, pool, { auth, gateway, tx, ledger, changed, audit, handleDbError }) {
  app.use('/api/evidence/verifications/:id/review', gateway);

  const aiVerifyLimiter = guard.rate(
    Number(process.env.VISION_VERIFY_PER_MINUTE) || 15,
    60 * 1000,
    (req) => `vision:${req.user ? req.user.id : req.ip}`
  );

  // Task 2: Real AI Vision Relevance Verification for Citizen Evidence & Officer Resolution Proof
  // Never stores rejected images; never trusts client-generated verification results.
  app.post('/api/evidence/verify-image', auth(), aiVerifyLimiter, async (req, res) => {
    try {
      const b = req.body || {};
      const requestedMode = b.mode === 'officer_resolution' ? 'officer_resolution' : 'citizen_evidence';
      if (requestedMode === 'officer_resolution' && req.user.role === 'citizen') {
        return res.status(403).json({ ok: false, error: 'Only officers or administrators can verify resolution proofs.' });
      }
      let category = sec.text(b.category, 140);
      let description = sec.text(b.description, 600);

      // If officer verifies against an existing ticket ID, load authoritative original category & description from DB
      if (requestedMode === 'officer_resolution' && b.ticketId) {
        const t = (await pool.query(
          'SELECT id, category, department, summary, original_text, officer_staff_id, assigned_officer_id, department_id, assignment_status FROM public.tickets WHERE UPPER(id) = UPPER($1) OR UPPER(complaint_id) = UPPER($1) LIMIT 1',
          [sec.text(b.ticketId, 64)]
        )).rows[0];
        if (!t) return res.status(404).json({ ok: false, error: 'Original complaint not found.' });
        if (req.user.role === 'officer' && !sec.canHandle(req.user, t)) {
          return res.status(403).json({ ok: false, error: 'You cannot verify proof for this complaint.' });
        }
        category = category || t.category || t.department || '';
        description = description || `${t.summary || ''} ${t.original_text || ''}`.trim();
      }

      const out = await imageRelevanceAI.verifyComplaintImage({
        image: b.image,
        category,
        description,
        mode: requestedMode
      });
      if (!out.ok) {
        return res.status(out.statusCode || 400).json({ ok: false, error: out.error });
      }
      return res.json(out);
    } catch (err) {
      return handleDbError(res, err, 'Could not verify image relevance.');
    }
  });

  // List evidence verifications (Officer sees assigned; Senior sees all)
  app.get('/api/evidence/verifications', auth('officer', 'senior'), async (req, res) => {
    try {
      const verdict = sec.text(req.query.verdict || '', 12).toUpperCase();
      const reviewStatus = sec.text(req.query.review_status || '', 30);
      const conds = [];
      const vals = [];
      if (['GREEN', 'YELLOW', 'RED'].includes(verdict)) { vals.push(verdict); conds.push(`ev.verdict = $${vals.length}`); }
      if (['not_required', 'pending_review', 'approved', 'rejected_resubmit'].includes(reviewStatus)) { vals.push(reviewStatus); conds.push(`ev.review_status = $${vals.length}`); }
      const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
      const r = await pool.query(
        `SELECT ev.*, t.complaint_id, t.summary, t.department, t.department_id, t.officer_staff_id, t.assigned_officer_id, t.status AS ticket_status
           FROM public.evidence_verification ev
           JOIN public.tickets t ON t.id = ev.ticket_id
           ${where}
          ORDER BY ev.created_at DESC
          LIMIT 100`,
        vals
      );
      const rows = req.user.role === 'officer'
        ? r.rows.filter((x) => sec.canHandle(req.user, x))
        : r.rows;
      return res.json({ ok: true, verifications: rows });
    } catch (err) {
      return handleDbError(res, err, 'Could not load evidence verifications.');
    }
  });

  // Ticket-scoped evidence verification history (strict ownership / RBAC)
  app.get('/api/evidence/ticket/:id', auth(), async (req, res) => {
    try {
      const id = sec.text(req.params.id, 64);
      const t = (await pool.query('SELECT * FROM public.tickets WHERE UPPER(id) = UPPER($1) OR UPPER(complaint_id) = UPPER($1) LIMIT 1', [id])).rows[0];
      if (!t) return res.status(404).json({ ok: false, error: 'Complaint not found.' });
      if (req.user.role === 'citizen' && Number(t.reporter_user_id) !== Number(req.user.id)) {
        return res.status(404).json({ ok: false, error: 'Complaint not found.' });
      }
      if (req.user.role === 'officer' && !sec.canHandle(req.user, t)) {
        return res.status(404).json({ ok: false, error: 'Complaint not found.' });
      }
      const r = await pool.query(
        `SELECT * FROM public.evidence_verification WHERE ticket_id = $1 ORDER BY created_at DESC LIMIT 20`,
        [t.id]
      );
      return res.json({ ok: true, ticketId: t.complaint_id || t.id, verifications: r.rows });
    } catch (err) {
      return handleDbError(res, err, 'Could not load evidence verification history.');
    }
  });

  // Run or re-run verification explicitly on a ticket's resolution photos
  app.post('/api/evidence/verify/:id', auth('officer', 'senior'), async (req, res) => {
    const id = sec.text(req.params.id, 64);
    try {
      const out = await tx(async (db) => {
        const t = (await db.query('SELECT * FROM public.tickets WHERE UPPER(id) = UPPER($1) OR UPPER(complaint_id) = UPPER($1) FOR UPDATE', [id])).rows[0];
        if (!t) return { code: 404, error: 'Complaint not found.' };
        if (req.user.role === 'officer' && !sec.canHandle(req.user, t)) {
          return { code: 403, error: 'You cannot verify evidence on this complaint.' };
        }
        const afterPhotos = Array.isArray(req.body?.photos) && req.body.photos.length
          ? req.body.photos
          : (Array.isArray(t.res_proofs) ? t.res_proofs : (t.res_proof ? [t.res_proof] : []));
        const result = await evidenceVerifier.runAndStoreVerification(db, {
          ticket: t,
          afterPhotos,
          actor: req.user,
          note: sec.text(req.body?.note || t.res_notes, 500),
          resolutionGps: req.body?.gps || null
        });
        await ledger(db, t.id, t.hash, `Evidence verification completed: ${result.evaluation.verdict} (${result.evaluation.confidence}% confidence)`, result.evaluation.verdict === 'RED' ? 'rose' : (result.evaluation.verdict === 'YELLOW' ? 'amber' : 'emerald'));
        return { verification: result.record, evaluation: result.evaluation };
      });
      if (out.error) return res.status(out.code).json({ ok: false, error: out.error });
      changed();
      return res.json({ ok: true, ...out });
    } catch (err) {
      return handleDbError(res, err, 'Could not run evidence verification.');
    }
  });

  // Human reviewer decision (Senior / Commissioner only — AI never declares guilt!)
  app.patch('/api/evidence/verifications/:id/review', auth('senior'), async (req, res) => {
    const id = Number(req.params.id);
    const status = sec.text(req.body?.review_status, 30);
    const notes = sec.text(req.body?.review_notes, 500);
    if (!Number.isInteger(id) || id < 1 || !['approved', 'rejected_resubmit'].includes(status)) {
      return res.status(400).json({ ok: false, error: 'Invalid verification ID or review_status (approved / rejected_resubmit).' });
    }
    try {
      const out = await tx(async (db) => {
        const r = await db.query(
          `UPDATE public.evidence_verification
              SET review_status = $2,
                  review_notes = $3,
                  reviewed_by_user_id = $4,
                  reviewed_by_name = $5,
                  reviewed_at = NOW()
            WHERE id = $1
            RETURNING *`,
          [id, status, notes || null, req.user.id, req.user.name]
        );
        if (!r.rows.length) return { code: 404, error: 'Verification record not found.' };
        const rec = r.rows[0];
        await db.query(
          `UPDATE public.tickets
              SET evidence_review_status = $2,
                  status = CASE WHEN $2 = 'rejected_resubmit' THEN 'In Progress' ELSE status END,
                  updated_at = NOW()
            WHERE id = $1`,
          [rec.ticket_id, status]
        );
        const t = (await db.query('SELECT hash FROM public.tickets WHERE id = $1', [rec.ticket_id])).rows[0];
        if (t) {
          await ledger(db, rec.ticket_id, t.hash, `Human evidence review: ${status}${notes ? ` (${notes})` : ''}`, status === 'approved' ? 'emerald' : 'amber');
        }
        if (audit) audit(`user:${req.user.id}`, 'EVIDENCE_REVIEWED', `${rec.ticket_id}:${status}`);
        return { verification: rec };
      });
      if (out.error) return res.status(out.code).json({ ok: false, error: out.error });
      changed();
      return res.json({ ok: true, ...out });
    } catch (err) {
      return handleDbError(res, err, 'Could not save human review decision.');
    }
  });
}

module.exports = { attachEvidenceRoutes };
