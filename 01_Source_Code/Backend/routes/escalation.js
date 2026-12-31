/**
 * CivicSetu — Extension 07: Reopening & Multi-Level Escalation API Routes
 */
const sec = require('../security');
const escalation = require('../services/escalationService');

function attachEscalationRoutes(app, pool, { auth, gateway, tx, ledger, view, changed, audit, handleDbError }) {
  app.use('/api/admin/escalations', gateway);

  // Escalation & reopen timeline for a single complaint (strict ownership / RBAC)
  app.get('/api/escalations/ticket/:id', auth(), async (req, res) => {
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
      const hist = await pool.query(
        `SELECT * FROM public.escalation_history WHERE ticket_id = $1 ORDER BY created_at ASC, id ASC`,
        [t.id]
      );
      return res.json({
        ok: true,
        ticketId: t.complaint_id || t.id,
        currentLevel: escalation.normalizeLevel(t),
        currentRoleLabel: escalation.ROLE_LABELS[escalation.normalizeLevel(t)],
        humanInterventionRequired: Boolean(t.human_intervention_required),
        reopenHistory: Array.isArray(t.reopen_history) ? t.reopen_history : [],
        deadlineHistory: Array.isArray(t.deadline_history) ? t.deadline_history : [],
        evidencePreservedCount: Array.isArray(t.original_evidence_preserved) ? t.original_evidence_preserved.length : 0,
        history: hist.rows
      });
    } catch (err) {
      return handleDbError(res, err, 'Could not load escalation timeline.');
    }
  });

  // Admin monitoring list of all escalations & Level 4 human intervention flags
  app.get('/api/admin/escalations', auth('senior'), async (_req, res) => {
    try {
      const [events, level4] = await Promise.all([
        pool.query(
          `SELECT eh.*, t.complaint_id, t.summary, t.department, t.status, t.escalation_level
             FROM public.escalation_history eh
             JOIN public.tickets t ON t.id = eh.ticket_id
            ORDER BY eh.created_at DESC
            LIMIT 150`
        ),
        pool.query(
          `SELECT id, complaint_id, summary, department, status, escalation_level, escalation_due_at, human_intervention_required
             FROM public.tickets
            WHERE archived_at IS NULL AND (human_intervention_required = TRUE OR escalation_level >= 3)
            ORDER BY updated_at DESC
            LIMIT 50`
        )
      ]);
      return res.json({ ok: true, events: events.rows, highLevelCases: level4.rows });
    } catch (err) {
      return handleDbError(res, err, 'Could not load escalation monitor.');
    }
  });

  // Citizen disputes a resolved/pending-verification complaint -> reopens SAME ID & escalates
  app.post('/api/complaints/:id/dispute', auth('citizen'), async (req, res) => {
    const id = sec.text(req.params.id, 64);
    try {
      const out = await tx(async (db) => {
        const t = (await db.query('SELECT * FROM public.tickets WHERE UPPER(id) = UPPER($1) OR UPPER(complaint_id) = UPPER($1) FOR UPDATE', [id])).rows[0];
        if (!t) return { code: 404, error: 'Complaint not found.' };
        if (Number(t.reporter_user_id) !== Number(req.user.id)) {
          return { code: 403, error: 'You can only dispute your own complaint.' };
        }
        if (!['Pending Verification', 'Verified Fixed', 'Resolved', 'Escalated'].includes(t.status)) {
          return { code: 400, error: 'Only resolved or pending-verification complaints can be disputed.' };
        }
        const resEsc = await escalation.disputeAndReopen(db, t, {
          citizen: req.user,
          reason: sec.text(req.body?.reason, 500)
        });
        await ledger(db, t.id, t.hash, `Citizen disputed resolution — reopened SAME ID & escalated to Level ${resEsc.event.to_level} (${resEsc.event.to_role_label})`, 'rose');
        return { event: resEsc.event, ticket: view(resEsc.ticket, req.user) };
      });
      if (out.error) return res.status(out.code).json({ ok: false, error: out.error });
      changed();
      return res.json({ ok: true, ...out });
    } catch (err) {
      if (err.statusCode) return res.status(err.statusCode).json({ ok: false, error: err.message });
      return handleDbError(res, err, 'Could not dispute and reopen complaint.');
    }
  });

  // Simulated-clock escalation endpoint (Admin only — lets judges test L1 -> L2 -> L3 -> L4 instantly!)
  app.post('/api/admin/escalations/simulate-clock', auth('senior'), async (req, res) => {
    const simDate = req.body?.simulatedNow ? new Date(req.body.simulatedNow) : null;
    if (!simDate || Number.isNaN(simDate.getTime())) {
      return res.status(400).json({ ok: false, error: 'Provide a valid ISO timestamp in simulatedNow (e.g. "2027-01-10T12:00:00Z").' });
    }
    const ticketId = req.body?.ticketId ? sec.text(req.body.ticketId, 64) : null;
    try {
      const escalated = await tx((db) => escalation.processMissedDeadlines(db, {
        nowDate: simDate,
        simulatedClock: true,
        ticketId,
        actor: req.user
      }));
      if (audit) audit(`user:${req.user.id}`, 'SIMULATED_CLOCK_ESCALATION', `${simDate.toISOString()} (${escalated.length} escalated)`);
      changed();
      return res.json({ ok: true, simulatedNow: simDate.toISOString(), escalatedCount: escalated.length, escalated });
    } catch (err) {
      return handleDbError(res, err, 'Could not run simulated-clock escalation.');
    }
  });
}

module.exports = { attachEscalationRoutes };
