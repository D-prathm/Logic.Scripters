/**
 * CivicSetu — Extension 05: Silent Citizens & Poor Connectivity Service
 *
 * Guarantees:
 *  - Server-backed complaint drafts (save, list, resume, delete).
 *  - Unique idempotency key ledger (public.complaint_submission_keys) ensuring repeated/offline
 *    retries produce ONLY ONE grievance and ONE complaint reference number.
 *  - Officer "Request More Info" sends a real notification to the citizen.
 *  - Automated reminder counter for silent citizens; urgent complaints flagged for human attention.
 *  - Silence NEVER means the citizen agrees the problem is resolved!
 */

const sec = require('../security');

async function saveDraft(db, userId, payload = {}) {
  const clientDraftId = sec.text(payload.client_draft_id || payload.clientDraftId || `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, 80);
  const summary = sec.text(payload.summary || payload.complaint_text || '', 200) || null;
  const complaintText = sec.text(payload.complaint_text || payload.text || '', 2000) || '';
  const status = ['draft', 'pending_sync', 'submitted'].includes(payload.status) ? payload.status : 'draft';

  const r = await db.query(
    `INSERT INTO public.complaint_drafts
     (client_draft_id, user_id, summary, complaint_text, category_id, category, ward, taluka, language, gps_json, metadata_json, status, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,NOW())
     ON CONFLICT (user_id, client_draft_id) DO UPDATE SET
       summary = EXCLUDED.summary,
       complaint_text = EXCLUDED.complaint_text,
       category_id = EXCLUDED.category_id,
       category = EXCLUDED.category,
       ward = EXCLUDED.ward,
       taluka = EXCLUDED.taluka,
       language = EXCLUDED.language,
       gps_json = EXCLUDED.gps_json,
       metadata_json = EXCLUDED.metadata_json,
       status = EXCLUDED.status,
       updated_at = NOW()
     RETURNING *`,
    [
      clientDraftId,
      userId,
      summary,
      complaintText,
      sec.text(payload.category_id || payload.categoryId, 20) || null,
      sec.text(payload.category, 120) || null,
      sec.text(payload.ward, 100) || null,
      sec.text(payload.taluka, 60) || 'Nanded',
      sec.text(payload.language, 20) || 'en-IN',
      payload.gps ? JSON.stringify(payload.gps) : null,
      JSON.stringify(payload.metadata && typeof payload.metadata === 'object' ? payload.metadata : {}),
      status
    ]
  );
  return r.rows[0];
}

async function listDrafts(db, userId) {
  const r = await db.query(
    `SELECT * FROM public.complaint_drafts
      WHERE user_id = $1 AND status <> 'deleted' AND status <> 'submitted'
      ORDER BY updated_at DESC
      LIMIT 50`,
    [userId]
  );
  return r.rows;
}

async function deleteDraft(db, userId, clientDraftId) {
  const r = await db.query(
    `UPDATE public.complaint_drafts
        SET status = 'deleted', updated_at = NOW()
      WHERE user_id = $1 AND client_draft_id = $2
      RETURNING *`,
    [userId, clientDraftId]
  );
  return r.rows[0] || null;
}

async function markDraftSubmitted(db, userId, clientDraftId, ticketId) {
  if (!clientDraftId) return null;
  const r = await db.query(
    `UPDATE public.complaint_drafts
        SET status = 'submitted', submitted_ticket_id = $3, updated_at = NOW()
      WHERE user_id = $1 AND client_draft_id = $2
      RETURNING *`,
    [userId, clientDraftId, ticketId]
  );
  return r.rows[0] || null;
}

/**
 * Record an idempotency submission key inside complaint registration transaction.
 */
async function recordSubmissionKey(db, { userId, idempotencyKey, ticketId = null, status = 'completed' }) {
  if (!idempotencyKey) return null;
  const r = await db.query(
    `INSERT INTO public.complaint_submission_keys (user_id, idempotency_key, ticket_id, status, attempt_count, first_seen_at, last_seen_at)
     VALUES ($1,$2,$3,$4,1,NOW(),NOW())
     ON CONFLICT (user_id, idempotency_key) DO UPDATE SET
       attempt_count = public.complaint_submission_keys.attempt_count + 1,
       ticket_id = COALESCE(public.complaint_submission_keys.ticket_id, EXCLUDED.ticket_id),
       status = COALESCE(EXCLUDED.status, public.complaint_submission_keys.status),
       last_seen_at = NOW()
     RETURNING *`,
    [userId, idempotencyKey, ticketId, status]
  );
  return r.rows[0];
}

/**
 * Officer requests additional info from citizen (creates real citizen notification).
 */
async function requestMoreInfo(db, { ticket, officer, question }) {
  const cleanQ = sec.text(question, 500);
  if (!cleanQ || cleanQ.length < 5) {
    const err = new Error('Please write a clear question (at least 5 characters) for the citizen.');
    err.statusCode = 400;
    throw err;
  }
  if (!ticket.reporter_user_id) {
    const err = new Error('This complaint does not have a linked citizen account to notify.');
    err.statusCode = 400;
    throw err;
  }
  const ins = await db.query(
    `INSERT INTO public.citizen_info_requests
     (ticket_id, citizen_user_id, requested_by_user_id, requested_by_name, question, status)
     VALUES ($1,$2,$3,$4,$5,'awaiting_citizen')
     RETURNING *`,
    [ticket.id, ticket.reporter_user_id, officer.id, officer.name, cleanQ]
  );
  await db.query(
    `INSERT INTO public.notifications (user_id, ticket_id, message, created_at)
     VALUES ($1,$2,$3,NOW())`,
    [ticket.reporter_user_id, ticket.id, `Officer ${officer.name} requested more information on ${ticket.complaint_id || ticket.id}: ${cleanQ}`.slice(0, 480)]
  );
  return ins.rows[0];
}

/**
 * Citizen responds to an officer's information request.
 */
async function respondToInfoRequest(db, { requestId, citizen, responseText }) {
  const cleanResp = sec.text(responseText, 1000);
  if (!cleanResp) {
    const err = new Error('Response text cannot be empty.');
    err.statusCode = 400;
    throw err;
  }
  const r = await db.query(
    `UPDATE public.citizen_info_requests
        SET citizen_response = $3,
            status = 'responded',
            urgent_flagged = FALSE,
            responded_at = NOW()
      WHERE id = $1 AND citizen_user_id = $2
      RETURNING *`,
    [requestId, citizen.id, cleanResp]
  );
  if (!r.rows.length) {
    const err = new Error('Information request not found.');
    err.statusCode = 404;
    throw err;
  }
  return r.rows[0];
}

/**
 * Send follow-up reminders to silent citizens and flag urgent unanswered cases for human attention.
 * NEVER closes or marks any complaint as resolved due to citizen silence!
 */
async function processSilentCitizenReminders(db, { nowDate = new Date(), minReminderIntervalHours = 24, urgentAfterReminders = 2 } = {}) {
  const openRes = await db.query(
    `SELECT r.*, t.priority, t.complaint_id, t.status AS ticket_status
       FROM public.citizen_info_requests r
       JOIN public.tickets t ON t.id = r.ticket_id
      WHERE r.status = 'awaiting_citizen'
        AND t.status NOT IN ('Verified Fixed', 'Resolved')`
  );
  const reminded = [];
  const flaggedUrgent = [];
  for (const reqRow of openRes.rows || []) {
    const lastTs = reqRow.last_reminded_at ? new Date(reqRow.last_reminded_at).getTime() : new Date(reqRow.created_at).getTime();
    const hoursSilent = (nowDate.getTime() - lastTs) / 3600000;
    if (hoursSilent < minReminderIntervalHours) continue;

    const nextCount = Number(reqRow.reminder_count || 0) + 1;
    const isUrgent = reqRow.priority === 'Critical' || reqRow.priority === 'High' || nextCount >= urgentAfterReminders;
    const nextStatus = isUrgent ? 'urgent_human_attention' : 'awaiting_citizen';

    await db.query(
      `UPDATE public.citizen_info_requests
          SET reminder_count = $2,
              last_reminded_at = $3,
              urgent_flagged = $4,
              status = $5
        WHERE id = $1`,
      [reqRow.id, nextCount, nowDate, isUrgent, nextStatus]
    );
    await db.query(
      `INSERT INTO public.notifications (user_id, ticket_id, message, created_at)
       VALUES ($1,$2,$3,NOW())`,
      [
        reqRow.citizen_user_id,
        reqRow.ticket_id,
        `Reminder #${nextCount}: Please reply to the officer's question on ${reqRow.complaint_id || reqRow.ticket_id}. Your complaint will NOT be closed without your confirmation.`
      ]
    );
    reminded.push({ requestId: reqRow.id, ticketId: reqRow.ticket_id, reminderCount: nextCount, urgent: isUrgent });
    if (isUrgent) {
      flaggedUrgent.push({ requestId: reqRow.id, ticketId: reqRow.ticket_id });
      const admins = await db.query(`SELECT id FROM public.users WHERE role = 'senior'`);
      for (const a of admins.rows || []) {
        await db.query(
          `INSERT INTO public.notifications (user_id, ticket_id, message, created_at)
           VALUES ($1,$2,$3,NOW())`,
          [a.id, reqRow.ticket_id, `Urgent human attention: Citizen has not responded after ${nextCount} reminder(s) on ${reqRow.complaint_id || reqRow.ticket_id}. Silence never closes this case.`]
        );
      }
    }
  }
  return { reminded, flaggedUrgent };
}

module.exports = {
  saveDraft,
  listDrafts,
  deleteDraft,
  markDraftSubmitted,
  recordSubmissionKey,
  requestMoreInfo,
  respondToInfoRequest,
  processSilentCitizenReminders
};
