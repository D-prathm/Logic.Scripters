/**
 * CivicSetu — Extension 05: Silent Citizens, Offline Drafts & Reminders API Routes
 */
const sec = require('../security');
const offline = require('../services/offlineSyncService');

function attachOfflineRoutes(app, pool, { auth, gateway, tx, changed, handleDbError }) {
  app.use('/api/admin/reminders', gateway);

  // ---- Citizen Server-Backed Drafts ----
  app.get('/api/drafts', auth('citizen'), async (req, res) => {
    try {
      const drafts = await offline.listDrafts(pool, req.user.id);
      return res.json({ ok: true, drafts });
    } catch (err) {
      return handleDbError(res, err, 'Could not load saved drafts.');
    }
  });

  app.post('/api/drafts', auth('citizen'), async (req, res) => {
    try {
      const draft = await offline.saveDraft(pool, req.user.id, req.body || {});
      return res.status(201).json({ ok: true, draft });
    } catch (err) {
      return handleDbError(res, err, 'Could not save complaint draft.');
    }
  });

  app.delete('/api/drafts/:clientDraftId', auth('citizen'), async (req, res) => {
    try {
      const deleted = await offline.deleteDraft(pool, req.user.id, sec.text(req.params.clientDraftId, 80));
      if (!deleted) return res.status(404).json({ ok: false, error: 'Draft not found.' });
      return res.json({ ok: true });
    } catch (err) {
      return handleDbError(res, err, 'Could not delete draft.');
    }
  });

  // ---- Officer Request More Information ----
  app.post('/api/complaints/:id/request-info', auth('officer', 'senior'), async (req, res) => {
    const id = sec.text(req.params.id, 64);
    try {
      const out = await tx(async (db) => {
        const t = (await db.query('SELECT * FROM public.tickets WHERE UPPER(id) = UPPER($1) OR UPPER(complaint_id) = UPPER($1) FOR UPDATE', [id])).rows[0];
        if (!t) return { code: 404, error: 'Complaint not found.' };
        if (req.user.role === 'officer' && !sec.canHandle(req.user, t)) {
          return { code: 403, error: 'You cannot request info on this complaint.' };
        }
        const infoReq = await offline.requestMoreInfo(db, {
          ticket: t,
          officer: req.user,
          question: req.body?.question
        });
        return { infoRequest: infoReq };
      });
      if (out.error) return res.status(out.code).json({ ok: false, error: out.error });
      changed();
      return res.status(201).json({ ok: true, ...out });
    } catch (err) {
      if (err.statusCode) return res.status(err.statusCode).json({ ok: false, error: err.message });
      return handleDbError(res, err, 'Could not send information request.');
    }
  });

  // ---- Citizen Pending Info Requests & Response ----
  app.get('/api/my-info-requests', auth('citizen'), async (req, res) => {
    try {
      const r = await pool.query(
        `SELECT r.*, t.complaint_id, t.summary
           FROM public.citizen_info_requests r
           JOIN public.tickets t ON t.id = r.ticket_id
          WHERE r.citizen_user_id = $1
          ORDER BY r.created_at DESC
          LIMIT 50`,
        [req.user.id]
      );
      return res.json({ ok: true, requests: r.rows });
    } catch (err) {
      return handleDbError(res, err, 'Could not load information requests.');
    }
  });

  app.post('/api/info-requests/:id/respond', auth('citizen'), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ ok: false, error: 'Invalid request ID.' });
    try {
      const infoRequest = await offline.respondToInfoRequest(pool, {
        requestId: id,
        citizen: req.user,
        responseText: req.body?.response
      });
      changed();
      return res.json({ ok: true, infoRequest });
    } catch (err) {
      if (err.statusCode) return res.status(err.statusCode).json({ ok: false, error: err.message });
      return handleDbError(res, err, 'Could not submit response.');
    }
  });

  // ---- Admin Trigger Silent-Citizen Reminders (supports simulatedNow for demo) ----
  app.post('/api/admin/reminders/process', auth('senior'), async (req, res) => {
    const nowDate = req.body?.simulatedNow ? new Date(req.body.simulatedNow) : new Date();
    if (Number.isNaN(nowDate.getTime())) return res.status(400).json({ ok: false, error: 'Invalid simulatedNow date.' });
    try {
      const result = await tx((db) => offline.processSilentCitizenReminders(db, {
        nowDate,
        minReminderIntervalHours: Number(req.body?.minHours) >= 0 ? Number(req.body.minHours) : 24,
        urgentAfterReminders: Number(req.body?.urgentAfter) >= 1 ? Number(req.body.urgentAfter) : 2
      }));
      changed();
      return res.json({ ok: true, ...result });
    } catch (err) {
      return handleDbError(res, err, 'Could not process silent citizen reminders.');
    }
  });
}

module.exports = { attachOfflineRoutes };
