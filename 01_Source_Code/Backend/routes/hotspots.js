/**
 * CivicSetu — Extension 06: Recurring Hotspots & Clustering API Routes
 */
const sec = require('../security');
const hotspotEngine = require('../services/hotspotEngine');

function attachHotspotRoutes(app, pool, { auth, gateway, tx, changed, audit, handleDbError }) {
  app.use('/api/admin/hotspots/scan', gateway);
  app.use('/api/admin/hotspots/:id/review', gateway);

  // Trigger real clustering & hotspot scan on live database records
  app.post('/api/admin/hotspots/scan', auth('senior'), async (_req, res) => {
    try {
      const result = await tx((db) => hotspotEngine.scanAndPersistHotspots(db));
      if (audit) audit(`user:${_req.user.id}`, 'HOTSPOT_SCAN', `${result.summary.recurringHotspots} hotspots, ${result.summary.duplicateIncidentClusters} duplicate clusters`);
      changed();
      return res.json({ ok: true, ...result });
    } catch (err) {
      return handleDbError(res, err, 'Could not run hotspot detection scan.');
    }
  });

  // Read clusters & hotspots (officers and senior admins only)
  app.get('/api/admin/hotspots', auth('officer', 'senior'), async (_req, res) => {
    try {
      const [clusters, hotspots] = await Promise.all([
        pool.query('SELECT * FROM public.grievance_clusters ORDER BY last_reported_at DESC NULLS LAST LIMIT 100'),
        pool.query('SELECT * FROM public.grievance_hotspots ORDER BY confidence_score DESC, updated_at DESC LIMIT 100')
      ]);
      return res.json({
        ok: true,
        clusters: clusters.rows,
        hotspots: hotspots.rows,
        disclaimer: 'AI-generated possible root causes and preventive actions are unconfirmed hypotheses requiring authorized officer review.'
      });
    } catch (err) {
      return handleDbError(res, err, 'Could not load recurring hotspots.');
    }
  });

  // Officer/Admin reviews a hotspot recommendation
  app.patch('/api/admin/hotspots/:id/review', auth('senior'), async (req, res) => {
    const id = Number(req.params.id);
    const status = sec.text(req.body?.status, 30);
    const note = sec.text(req.body?.review_note, 500);
    if (!Number.isInteger(id) || id < 1 || !['open_review', 'confirmed_by_officer', 'inspection_scheduled', 'resolved', 'false_positive'].includes(status)) {
      return res.status(400).json({ ok: false, error: 'Invalid hotspot ID or status.' });
    }
    try {
      const r = await pool.query(
        `UPDATE public.grievance_hotspots
            SET status = $2,
                review_note = $3,
                reviewed_by_user_id = $4,
                reviewed_by_name = $5,
                reviewed_at = NOW(),
                updated_at = NOW()
          WHERE id = $1
          RETURNING *`,
        [id, status, note || null, req.user.id, req.user.name]
      );
      if (!r.rows.length) return res.status(404).json({ ok: false, error: 'Hotspot not found.' });
      if (audit) audit(`user:${req.user.id}`, 'HOTSPOT_REVIEWED', `${id}:${status}`);
      return res.json({ ok: true, hotspot: r.rows[0] });
    } catch (err) {
      return handleDbError(res, err, 'Could not update hotspot review.');
    }
  });
}

module.exports = { attachHotspotRoutes };
