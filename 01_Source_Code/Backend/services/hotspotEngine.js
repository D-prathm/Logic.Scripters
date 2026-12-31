/**
 * CivicSetu — Extension 06: Recurring Hotspots & Possible Root-Cause Engine
 *
 * Explicitly distinguishes:
 *  - Scenario A ('duplicate_incident'): Multiple reports of the SAME problem within a short
 *    window (<= 48h) with no prior completed repair separating them.
 *  - Scenario B ('recurring_hotspot'): Repeated reports in the SAME area/category over time
 *    (>= 7 days span OR reported again AFTER a prior repair/resolution).
 *
 * IMPORTANT:
 *  - Never presents AI root causes as confirmed facts.
 *  - Uses only real DB complaint records (zero fake demo rows).
 */

const { haversineMeters } = require('./evidenceVerifier');

const ROOT_CAUSE_RULES = [
  {
    match: /water|pipe|leak|supply|tap|tanker/i,
    rootCause: 'Possible aging/corroded water pipeline joints, excessive pressure surge, or incomplete previous patch repair.',
    action: 'Schedule pressure-test and ultrasonic leak inspection along this ward feeder line before repeat patching.'
  },
  {
    match: /drain|sew|manhole|flood|block/i,
    rootCause: 'Possible recurring silt/plastic blockage, undersized storm-water drain gradient, or missing trap grating.',
    action: 'Schedule pre-monsoon desilting, CCTV pipe camera inspection, and grate replacement at this junction.'
  },
  {
    match: /road|pothole|bridge|culvert|footpath|excavat/i,
    rootCause: 'Possible sub-base water seepage (check nearby water/drain lines), heavy axle overloading, or poor cold-mix curing.',
    action: 'Coordinate joint PWD + Water/Sewer inspection to fix underground seepage before resurfacing.'
  },
  {
    match: /electric|light|wire|power|signal/i,
    rootCause: 'Possible weathered underground cable insulation, moisture ingress in feeder pillar, or overloaded pole circuit.',
    action: 'Perform thermographic feeder check, insulation test, and replace damaged earthing/junction boxes.'
  },
  {
    match: /garbage|sanit|waste|dump|litter/i,
    rootCause: 'Possible missed collection route timing, insufficient bin capacity for local footfall, or unmonitored dumping spot.',
    action: 'Audit waste-truck GPS route coverage, adjust pickup frequency, and evaluate bin relocation/CCTV notice.'
  }
];

function inferRootCause(category, dept) {
  const hay = `${category || ''} ${dept || ''}`;
  const hit = ROOT_CAUSE_RULES.find((r) => r.match.test(hay));
  return hit || {
    rootCause: 'Possible recurring systemic maintenance or resource-scheduling gap in this locality (unconfirmed hypothesis).',
    action: 'Conduct an on-site preventive engineering audit and review previous closure notes.'
  };
}

function getTicketEpochMs(t) {
  if (t.created_at) {
    const ms = new Date(t.created_at).getTime();
    if (Number.isFinite(ms)) return ms;
  }
  if (t.created_at_epoch) return Number(t.created_at_epoch) * 1000;
  return Date.now();
}

function isSameLocality(a, b, maxMeters = 350) {
  const ga = a.gps && Number.isFinite(Number(a.gps.lat)) && Number.isFinite(Number(a.gps.lng))
    ? { lat: Number(a.gps.lat), lng: Number(a.gps.lng) } : null;
  const gb = b.gps && Number.isFinite(Number(b.gps.lat)) && Number.isFinite(Number(b.gps.lng))
    ? { lat: Number(b.gps.lat), lng: Number(b.gps.lng) } : null;
  if (ga && gb) {
    const d = haversineMeters(ga, gb);
    if (d !== null) return d <= maxMeters;
  }
  return String(a.ward || '').trim().toLowerCase() === String(b.ward || '').trim().toLowerCase();
}

function canonicalGroupKey(t) {
  const cat = String(t.category_id || t.category || t.department || 'general').trim().toLowerCase();
  const ward = String(t.ward || t.taluka || 'nanded').trim().toLowerCase();
  return `${cat}::${ward}`;
}

/**
 * Pure clustering & hotspot analyzer (works on real DB rows and in unit tests).
 */
function analyzeTickets(tickets = [], { geoRadiusMeters = 350, duplicateWindowHours = 48, recurringSpanDays = 7 } = {}) {
  const valid = (tickets || []).filter((t) => t && !t.archived_at);
  const byCat = new Map();
  for (const t of valid) {
    const catKey = String(t.category_id || t.category || t.department || 'General').trim().toLowerCase();
    if (!byCat.has(catKey)) byCat.set(catKey, []);
    byCat.get(catKey).push(t);
  }

  const clusters = [];
  const hotspots = [];

  for (const [_catKey, group] of byCat.entries()) {
    // Build spatial/ward connected components
    const visited = new Set();
    for (let i = 0; i < group.length; i++) {
      if (visited.has(i)) continue;
      const comp = [group[i]];
      visited.add(i);
      for (let j = i + 1; j < group.length; j++) {
        if (visited.has(j)) continue;
        if (comp.some((member) => isSameLocality(member, group[j], geoRadiusMeters))) {
          comp.push(group[j]);
          visited.add(j);
        }
      }
      if (comp.length < 2) continue;

      comp.sort((a, b) => getTicketEpochMs(a) - getTicketEpochMs(b));
      const firstMs = getTicketEpochMs(comp[0]);
      const lastMs = getTicketEpochMs(comp[comp.length - 1]);
      const spanHours = (lastMs - firstMs) / 3600000;
      const spanDays = Number((spanHours / 24).toFixed(2));
      const repairedItems = comp.filter((x) =>
        ['Verified Fixed', 'Resolved', 'Pending Verification'].includes(x.status) || Boolean(x.resolved_at_epoch)
      );
      const priorRepairCount = repairedItems.length;

      // Distinguish Scenario A (single incident multi-report) vs Scenario B (recurring post-repair hotspot)
      const isReopenedAfterRepair = repairedItems.some((r) => {
        const repTs = r.resolved_at_epoch ? Number(r.resolved_at_epoch) * 1000 : getTicketEpochMs(r);
        return comp.some((other) => other.id !== r.id && getTicketEpochMs(other) > repTs);
      });
      const isRecurring = isReopenedAfterRepair || spanDays >= recurringSpanDays || (priorRepairCount >= 1 && spanHours > duplicateWindowHours);
      const clusterType = isRecurring ? 'recurring_hotspot' : 'duplicate_incident';

      const gpsPts = comp
        .map((x) => x.gps)
        .filter((g) => g && Number.isFinite(Number(g.lat)) && Number.isFinite(Number(g.lng)));
      const centerLat = gpsPts.length ? Number((gpsPts.reduce((s, g) => s + Number(g.lat), 0) / gpsPts.length).toFixed(5)) : null;
      const centerLng = gpsPts.length ? Number((gpsPts.reduce((s, g) => s + Number(g.lng), 0) / gpsPts.length).toFixed(5)) : null;

      const sample = comp[0];
      const catLabel = sample.category || sample.department || 'General Civic Issue';
      const wardLabel = sample.ward || sample.taluka || 'Nanded';
      const hint = inferRootCause(catLabel, sample.department);
      const key = `${clusterType}:${canonicalGroupKey(sample)}:${comp.map((x) => x.id).sort()[0]}`;

      const confidenceScore = isRecurring
        ? Math.min(94, Number((58 + comp.length * 7 + priorRepairCount * 9 + (gpsPts.length >= 2 ? 6 : 0)).toFixed(1)))
        : Math.min(92, Number((55 + comp.length * 6 + (gpsPts.length >= 2 ? 10 : 0)).toFixed(1)));
      const confidenceLabel = confidenceScore >= 80 ? 'HIGH' : (confidenceScore >= 60 ? 'MEDIUM' : 'LOW');

      const clusterObj = {
        cluster_key: key,
        cluster_type: clusterType,
        category: catLabel,
        category_id: sample.category_id || null,
        ward: wardLabel,
        taluka: sample.taluka || 'Nanded',
        department: sample.department || null,
        center_lat: centerLat,
        center_lng: centerLng,
        radius_meters: gpsPts.length >= 2 ? geoRadiusMeters : null,
        complaint_ids: comp.map((x) => x.complaint_id || x.id),
        complaint_count: comp.length,
        prior_repair_count: priorRepairCount,
        first_reported_at: new Date(firstMs).toISOString(),
        last_reported_at: new Date(lastMs).toISOString(),
        span_days: spanDays,
        possible_root_cause: isRecurring
          ? hint.rootCause
          : `Likely a single active ${catLabel.toLowerCase()} incident reported by ${comp.length} citizens within ${Math.max(1, Math.round(spanHours))} hour(s).`,
        confidence_level: confidenceScore,
        recommended_action: isRecurring
          ? hint.action
          : 'Merge field dispatch to avoid duplicate crew visits; link duplicate reports to one primary incident.',
        ai_note: 'AI-assisted analytical hypothesis — requires authorized officer verification.'
      };
      clusters.push(clusterObj);

      if (isRecurring) {
        hotspots.push({
          cluster_key: key,
          hotspot_code: `HS-${String(sample.category_id || 'GEN').toUpperCase()}-${wardLabel.replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase()}-${comp.length}`,
          title: `Recurring ${catLabel} Hotspot — ${wardLabel}`,
          category: catLabel,
          ward: wardLabel,
          taluka: sample.taluka || 'Nanded',
          department: sample.department || null,
          center_lat: centerLat,
          center_lng: centerLng,
          complaint_ids: clusterObj.complaint_ids,
          dates_summary: comp.map((x) => ({
            id: x.complaint_id || x.id,
            reportedAt: new Date(getTicketEpochMs(x)).toISOString().slice(0, 10),
            status: x.status
          })),
          repair_history_summary: repairedItems.map((r) => ({
            id: r.complaint_id || r.id,
            status: r.status,
            note: r.res_notes || 'Previously closed/repaired'
          })),
          possible_root_cause: hint.rootCause,
          confidence_label: confidenceLabel,
          confidence_score: confidenceScore,
          recommended_preventive_action: hint.action
        });
      }
    }
  }

  return {
    clusters,
    hotspots,
    summary: {
      totalTicketsAnalyzed: valid.length,
      duplicateIncidentClusters: clusters.filter((c) => c.cluster_type === 'duplicate_incident').length,
      recurringHotspots: hotspots.length
    }
  };
}

/**
 * Scan real tickets in DB and persist clusters + hotspots (idempotent upsert).
 */
async function scanAndPersistHotspots(db) {
  const rows = (await db.query(
    `SELECT id, complaint_id, category, category_id, department, ward, taluka, gps, status,
            created_at, created_at_epoch, resolved_at_epoch, res_notes, archived_at
       FROM public.tickets
      WHERE archived_at IS NULL
      ORDER BY created_at ASC
      LIMIT 1000`
  )).rows;

  const result = analyzeTickets(rows);
  const clusterIdByKey = new Map();

  for (const c of result.clusters) {
    const r = await db.query(
      `INSERT INTO public.grievance_clusters
       (cluster_key, cluster_type, category, category_id, ward, taluka, department,
        center_lat, center_lng, radius_meters, complaint_ids, complaint_count, prior_repair_count,
        first_reported_at, last_reported_at, span_days, possible_root_cause, confidence_level,
        recommended_action, ai_note, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,$15,$16,$17,$18,$19,$20,NOW())
       ON CONFLICT (cluster_key) DO UPDATE SET
         complaint_ids = EXCLUDED.complaint_ids,
         complaint_count = EXCLUDED.complaint_count,
         prior_repair_count = EXCLUDED.prior_repair_count,
         last_reported_at = EXCLUDED.last_reported_at,
         span_days = EXCLUDED.span_days,
         possible_root_cause = EXCLUDED.possible_root_cause,
         confidence_level = EXCLUDED.confidence_level,
         recommended_action = EXCLUDED.recommended_action,
         updated_at = NOW()
       RETURNING id`,
      [
        c.cluster_key, c.cluster_type, c.category, c.category_id, c.ward, c.taluka, c.department,
        c.center_lat, c.center_lng, c.radius_meters, JSON.stringify(c.complaint_ids), c.complaint_count,
        c.prior_repair_count, c.first_reported_at, c.last_reported_at, c.span_days,
        c.possible_root_cause, c.confidence_level, c.recommended_action, c.ai_note
      ]
    );
    if (r.rows[0]) clusterIdByKey.set(c.cluster_key, r.rows[0].id);
  }

  for (const h of result.hotspots) {
    const cid = clusterIdByKey.get(h.cluster_key) || null;
    await db.query(
      `INSERT INTO public.grievance_hotspots
       (cluster_id, hotspot_code, title, category, ward, taluka, department, center_lat, center_lng,
        complaint_ids, dates_summary, repair_history_summary, possible_root_cause,
        confidence_label, confidence_score, recommended_preventive_action, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12::jsonb,$13,$14,$15,$16,NOW())
       ON CONFLICT (hotspot_code) DO UPDATE SET
         complaint_ids = EXCLUDED.complaint_ids,
         dates_summary = EXCLUDED.dates_summary,
         repair_history_summary = EXCLUDED.repair_history_summary,
         possible_root_cause = EXCLUDED.possible_root_cause,
         confidence_label = EXCLUDED.confidence_label,
         confidence_score = EXCLUDED.confidence_score,
         recommended_preventive_action = EXCLUDED.recommended_preventive_action,
         updated_at = NOW()`,
      [
        cid, h.hotspot_code, h.title, h.category, h.ward, h.taluka, h.department, h.center_lat, h.center_lng,
        JSON.stringify(h.complaint_ids), JSON.stringify(h.dates_summary), JSON.stringify(h.repair_history_summary),
        h.possible_root_cause, h.confidence_label, h.confidence_score, h.recommended_preventive_action
      ]
    );
  }

  return result;
}

module.exports = {
  inferRootCause,
  isSameLocality,
  analyzeTickets,
  scanAndPersistHotspots
};
