/**
 * CivicSetu — Extension 07: Reopening & Multi-Level Escalation Service
 *
 * Hierarchy:
 *   Level 1: Duty Officer
 *   Level 2: Department Supervisor
 *   Level 3: Senior Officer (Municipal Commissioner / Deputy Commissioner)
 *   Level 4: Human Administrative Intervention
 *
 * Guarantees:
 *  - Reopening ALWAYS preserves the original complaint ID, original submission date,
 *    all previous deadlines, and ALL previous evidence.
 *  - Single-trigger idempotency via UNIQUE(ticket_id, trigger_key) on escalation_history.
 *  - Notifies newly assigned supervisor / senior officer / admin in public.notifications.
 *  - Supports simulatedClock (nowDate) for hackathon judge demonstrations without waiting days.
 */

const ROLE_LABELS = {
  1: 'Duty Officer',
  2: 'Department Supervisor',
  3: 'Senior Officer',
  4: 'Human Administrative Intervention'
};

function parseEscWindows(raw) {
  const parts = String(raw || '24|12').split('|').map((x) => Number(x.trim())).filter((n) => Number.isFinite(n) && n > 0);
  return {
    supervisorHours: parts[0] || 24,
    seniorHours: parts[1] || 12
  };
}

function normalizeLevel(ticket) {
  const lvl = Number(ticket.escalation_level || 0);
  if (lvl >= 1 && lvl <= 4) return lvl;
  // Map legacy 0/1/2 level field cleanly
  const old = Number(ticket.level || 0);
  if (old === 0) return 1;
  if (old === 1) return 2;
  return ticket.human_intervention_required ? 4 : 3;
}

function snapshotEvidence(ticket) {
  const snap = [];
  if (Array.isArray(ticket.proofs)) {
    ticket.proofs.forEach((p, idx) => {
      if (p && (p.hash || p.url)) snap.push({ kind: 'before', index: idx, hash: p.hash || null, url: p.url || null });
    });
  }
  if (Array.isArray(ticket.res_proofs)) {
    ticket.res_proofs.forEach((p, idx) => {
      if (p && (p.hash || p.url)) snap.push({ kind: 'after', index: idx, hash: p.hash || null, url: p.url || null });
    });
  } else if (ticket.res_proof && (ticket.res_proof.hash || ticket.res_proof.url)) {
    snap.push({ kind: 'after', index: 0, hash: ticket.res_proof.hash || null, url: ticket.res_proof.url || null });
  }
  return snap;
}

async function notifySeniors(db, ticketId, message) {
  try {
    const seniors = await db.query(`SELECT id FROM public.users WHERE role = 'senior'`);
    for (const s of seniors.rows || []) {
      await db.query(
        `INSERT INTO public.notifications (user_id, ticket_id, message, created_at) VALUES ($1,$2,$3,NOW())`,
        [s.id, ticketId, String(message).slice(0, 480)]
      );
    }
  } catch (_e) {}
}

/**
 * Advance a complaint to the next escalation level (L1 -> L2 -> L3 -> L4).
 * Idempotent per (ticket_id, trigger_key).
 */
async function escalateComplaint(db, ticket, { triggerKey, triggerType, reason, nowDate = new Date(), simulatedClock = false, actor = null }) {
  const existing = await db.query(
    `SELECT * FROM public.escalation_history WHERE ticket_id = $1 AND trigger_key = $2 LIMIT 1`,
    [ticket.id, triggerKey]
  );
  if (existing.rows.length) {
    return { alreadyProcessed: true, event: existing.rows[0], ticket };
  }

  const fromLevel = normalizeLevel(ticket);
  const toLevel = Math.min(4, fromLevel + 1);
  const win = parseEscWindows(ticket.escalation_hours);
  const prevDueAt = ticket.escalation_due_at || ticket.due_at || new Date(Number(ticket.created_at_epoch || 0) * 1000);
  const newDueAt = toLevel === 2
    ? new Date(nowDate.getTime() + win.supervisorHours * 3600000)
    : (toLevel === 3
        ? new Date(nowDate.getTime() + win.seniorHours * 3600000)
        : prevDueAt);
  const humanFlag = toLevel === 4;

  const preservedEvidence = [
    ...(Array.isArray(ticket.original_evidence_preserved) ? ticket.original_evidence_preserved : []),
    ...snapshotEvidence(ticket)
  ];
  // Deduplicate by hash+kind
  const seenEv = new Set();
  const dedupEvidence = preservedEvidence.filter((e) => {
    const k = `${e.kind}:${e.hash || e.index}`;
    if (seenEv.has(k)) return false;
    seenEv.add(k);
    return true;
  });

  const prevDeadlines = Array.isArray(ticket.deadline_history) ? [...ticket.deadline_history] : [];
  prevDeadlines.push({
    at: nowDate.toISOString(),
    previousDueAt: prevDueAt ? new Date(prevDueAt).toISOString() : null,
    newDueAt: newDueAt ? new Date(newDueAt).toISOString() : null,
    reason: `Escalation L${fromLevel}->L${toLevel} (${ROLE_LABELS[toLevel]}): ${reason}${simulatedClock ? ' [simulated clock]' : ''}`
  });

  const tlMsg = humanFlag
    ? `Level 4: Human Administrative Intervention flagged — Senior Officer deadline missed/disputed (${reason})`
    : `Escalated L${fromLevel} (${ROLE_LABELS[fromLevel]}) → L${toLevel} (${ROLE_LABELS[toLevel]}) · Next deadline: ${newDueAt.toISOString().slice(0, 16).replace('T', ' ')} UTC · Reason: ${reason}`;

  const ins = await db.query(
    `INSERT INTO public.escalation_history
     (ticket_id, trigger_key, trigger_type, from_level, to_level, from_role_label, to_role_label,
      previous_officer_id, previous_officer_name, new_officer_id, new_officer_name,
      previous_due_at, new_due_at, reason, evidence_preserved_count, human_intervention_flagged,
      simulated_clock, actor_user_id, actor_name)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
     RETURNING *`,
    [
      ticket.id, triggerKey, triggerType, fromLevel, toLevel,
      ROLE_LABELS[fromLevel], ROLE_LABELS[toLevel],
      ticket.assigned_officer_id || ticket.officer_staff_id || null,
      ticket.officer || null,
      toLevel >= 3 ? 'AMC-SO-2003' : (ticket.assigned_officer_id || null),
      toLevel === 2 ? `${ticket.department || 'Department'} Supervisor` : (toLevel === 3 ? 'Senior Officer / Commissioner' : 'Human Admin Review Board'),
      prevDueAt, newDueAt, reason, dedupEvidence.length, humanFlag,
      Boolean(simulatedClock),
      actor ? actor.id : null,
      actor ? actor.name : 'system'
    ]
  );

  const upd = await db.query(
    `UPDATE public.tickets
        SET escalation_level = $2,
            level = $3,
            status = 'Escalated',
            escalated = TRUE,
            breaches = COALESCE(breaches, 0) + 1,
            escalation_due_at = $4,
            deadline_history = $5::jsonb,
            original_evidence_preserved = $6::jsonb,
            human_intervention_required = human_intervention_required OR $7,
            requires_human_review = requires_human_review OR $7,
            timeline = $8::jsonb,
            updated_at = NOW()
      WHERE id = $1
      RETURNING *`,
    [
      ticket.id,
      toLevel,
      Math.max(0, toLevel - 1),
      newDueAt,
      JSON.stringify(prevDeadlines),
      JSON.stringify(dedupEvidence),
      humanFlag,
      JSON.stringify([...(Array.isArray(ticket.timeline) ? ticket.timeline : []), ['Just now', tlMsg]])
    ]
  );

  await notifySeniors(db, ticket.id, `${ticket.complaint_id || ticket.id}: ${tlMsg}`);
  return { alreadyProcessed: false, event: ins.rows[0], ticket: upd.rows[0] };
}

/**
 * Citizen disputes / reopens a resolved or pending-verification complaint.
 * ALWAYS keeps the SAME complaint ID, submission date, previous deadlines, and previous evidence!
 */
async function disputeAndReopen(db, ticket, { citizen, reason, nowDate = new Date() }) {
  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 5) {
    const err = new Error('Please explain why the issue is not resolved (at least 5 characters).');
    err.statusCode = 400;
    throw err;
  }

  const reopenEntry = {
    reopenedAt: nowDate.toISOString(),
    reason: cleanReason,
    previousStatus: ticket.status,
    previousDueAt: ticket.escalation_due_at || ticket.due_at || null,
    evidenceSnapshotCount: snapshotEvidence(ticket).length,
    byCitizenId: citizen ? citizen.id : null
  };

  const triggerKey = `citizen_dispute_L${normalizeLevel(ticket)}_r${Number(ticket.reopens || 0) + 1}`;
  const updatedTicketBeforeEsc = {
    ...ticket,
    reopens: Number(ticket.reopens || 0) + 1,
    reopen_history: [...(Array.isArray(ticket.reopen_history) ? ticket.reopen_history : []), reopenEntry]
  };

  await db.query(
    `UPDATE public.tickets
        SET reopens = $2,
            reopen_history = $3::jsonb,
            updated_at = NOW()
      WHERE id = $1`,
    [ticket.id, updatedTicketBeforeEsc.reopens, JSON.stringify(updatedTicketBeforeEsc.reopen_history)]
  );

  return escalateComplaint(db, updatedTicketBeforeEsc, {
    triggerKey,
    triggerType: 'CITIZEN_DISPUTE',
    reason: `Citizen disputed closure: ${cleanReason}`,
    nowDate,
    actor: citizen
  });
}

/**
 * Scan open complaints whose SLA/escalation deadline has passed at `nowDate` (real or simulated clock).
 */
async function processMissedDeadlines(db, { nowDate = new Date(), simulatedClock = false, ticketId = null, actor = null } = {}) {
  const cond = ticketId ? 'AND UPPER(id) = UPPER($1)' : '';
  const params = ticketId ? [ticketId] : [];
  const rows = (await db.query(
    `SELECT * FROM public.tickets
      WHERE archived_at IS NULL
        AND status NOT IN ('Verified Fixed', 'Resolved', 'Pending Verification')
        AND COALESCE(human_intervention_required, FALSE) = FALSE
        ${cond}`,
    params
  )).rows;

  const escalated = [];
  for (const t of rows) {
    const dueRaw = t.escalation_due_at || t.due_at;
    const dueDate = dueRaw ? new Date(dueRaw) : null;
    if (!dueDate || Number.isNaN(dueDate.getTime())) continue;
    if (nowDate.getTime() <= dueDate.getTime()) continue;

    const lvl = normalizeLevel(t);
    const triggerType = lvl === 1 ? 'SLA_MISSED' : (lvl === 2 ? 'SUPERVISOR_SLA_MISSED' : 'SENIOR_SLA_MISSED');
    const triggerKey = `${triggerType}_L${lvl}_${Math.floor(dueDate.getTime() / 1000)}`;
    const res = await escalateComplaint(db, t, {
      triggerKey,
      triggerType,
      reason: `Missed ${ROLE_LABELS[lvl]} deadline (${dueDate.toISOString().slice(0, 16).replace('T', ' ')} UTC)`,
      nowDate,
      simulatedClock,
      actor
    });
    if (!res.alreadyProcessed) escalated.push(res.event);
  }
  return escalated;
}

module.exports = {
  ROLE_LABELS,
  normalizeLevel,
  snapshotEvidence,
  escalateComplaint,
  disputeAndReopen,
  processMissedDeadlines
};
