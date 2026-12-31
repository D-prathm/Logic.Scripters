/**
 * CivicSetu — Extensions 04, 05 & 07 Citizen Portal Integration
 *  - Ext 04: Evidence Verification badge (GREEN/YELLOW/RED) inside Tracking
 *  - Ext 05: Connection status indicator, Pending Uploads queue with idempotent auto-retry,
 *            Server-backed Saved Drafts, and Officer Info Requests / Reminders reply UI
 *  - Ext 07: Dispute & Reopen SAME complaint ID + Escalation Timeline viewer
 */
(() => {
  const QUEUE_KEY = 'civicsetu_pending_uploads_v1';
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
  const getSession = () => { try { return JSON.parse(sessionStorage.getItem('ct_demo_user') || 'null'); } catch { return null; } };
  const readQueue = () => { try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch { return []; } };
  const writeQueue = (q) => { try { localStorage.setItem(QUEUE_KEY, JSON.stringify(q)); } catch {} };

  async function api(url, opts = {}) {
    const s = getSession();
    if (!s || !s.token) throw new Error('Sign in required');
    const r = await fetch(url, {
      ...opts,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.token, ...(opts.headers || {}) }
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
    return d;
  }

  function renderConnectivityBar() {
    let bar = document.getElementById('cs-conn-bar');
    const regSec = document.getElementById('v-home') || document.getElementById('v-register');
    if (!bar && regSec) {
      bar = document.createElement('div');
      bar.id = 'cs-conn-bar';
      bar.className = 'mb-3 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs';
      regSec.prepend(bar);
    }
    if (!bar) return;
    const online = navigator.onLine;
    const q = readQueue();
    bar.className = `mb-3 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs ${online ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-300 text-amber-900'}`;
    bar.innerHTML = `
      <div class="flex items-center gap-2 font-semibold">
        <span class="w-2.5 h-2.5 rounded-full ${online ? 'bg-emerald-500' : 'bg-amber-500'}"></span>
        <span>${online ? 'Online — Connected to CivicSetu' : 'Offline — Submissions will be saved locally & retried automatically'}</span>
      </div>
      <div class="flex items-center gap-2">
        <span class="px-2 py-0.5 rounded-full bg-white border font-bold">Pending Uploads: ${q.length}</span>
        ${q.length ? '<button id="cs-retry-queue" type="button" class="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-bold">Retry Now</button>' : ''}
      </div>`;
    const retryBtn = document.getElementById('cs-retry-queue');
    if (retryBtn) retryBtn.onclick = flushQueue;
  }

  async function flushQueue() {
    if (!navigator.onLine) return;
    const q = readQueue();
    if (!q.length) return;
    const remaining = [];
    for (const item of q) {
      try {
        await api('/api/complaints', { method: 'POST', body: JSON.stringify(item.payload) });
        if (typeof toast === 'function') toast('Queued complaint synced', `Submitted safely with idempotency key ${item.payload.requestKey.slice(0, 8)}…`, 'emer');
      } catch (_err) {
        remaining.push(item);
      }
    }
    writeQueue(remaining);
    renderConnectivityBar();
    if (remaining.length !== q.length && window.CivicSetuAPI?.hydrateFromBackend) {
      await window.CivicSetuAPI.hydrateFromBackend();
    }
  }

  function queueOfflineSubmission(payload) {
    const q = readQueue();
    const key = payload.requestKey || (crypto.randomUUID ? crypto.randomUUID() : `idem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    const enriched = { ...payload, requestKey: key };
    if (!q.some((x) => x.payload.requestKey === key)) {
      q.push({ savedAt: new Date().toISOString(), payload: enriched });
      writeQueue(q);
    }
    renderConnectivityBar();
    return enriched;
  }

  // Intercept offline network failures inside CivicSetuAPI.registerComplaint cleanly
  function hookOfflineQueue() {
    if (!window.CivicSetuAPI || window.CivicSetuAPI._offlineHooked) return;
    const orig = window.CivicSetuAPI.registerComplaint;
    window.CivicSetuAPI.registerComplaint = async function (payload) {
      const key = payload.requestKey || (crypto.randomUUID ? crypto.randomUUID() : `idem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
      const withKey = { ...payload, requestKey: key };
      if (!navigator.onLine) {
        queueOfflineSubmission(withKey);
        throw new Error('You appear to be offline. Your complaint was safely queued locally and will auto-submit (once, zero duplicates) when you reconnect.');
      }
      try {
        return await orig.call(this, withKey);
      } catch (err) {
        if (/Cannot connect|Failed to fetch|NetworkError/i.test(err.message || '')) {
          queueOfflineSubmission(withKey);
          throw new Error('Connection dropped during submission. Saved to Pending Uploads and will retry automatically with the same idempotency key.');
        }
        throw err;
      }
    };
    window.CivicSetuAPI._offlineHooked = true;
  }

  async function renderInfoRequestsPanel() {
    const s = getSession();
    if (!s || s.role !== 'citizen') return;
    const host = document.getElementById('v-tracking');
    if (!host) return;
    let box = document.getElementById('cs-info-req-box');
    if (!box) {
      box = document.createElement('div');
      box.id = 'cs-info-req-box';
      box.className = 'card p-4 space-y-2 hidden';
      host.prepend(box);
    }
    try {
      const d = await api('/api/my-info-requests');
      const open = (d.requests || []).filter((r) => r.status !== 'responded');
      if (!open.length) { box.classList.add('hidden'); return; }
      box.classList.remove('hidden');
      box.innerHTML = `<div class="text-sm font-bold text-amber-900">Action Needed: Officer Requested Additional Information (${open.length})</div>
        <p class="text-xs text-slate-600">Your complaint will <b>never</b> be closed automatically if you miss a message.</p>
        ${open.map((r) => `<div class="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs space-y-1.5">
          <div><b class="font-mono text-royal">${esc(r.complaint_id || r.ticket_id)}</b> · From ${esc(r.requested_by_name)} ${r.reminder_count ? `<span class="px-1.5 py-0.5 rounded bg-amber-200 font-bold">Reminder #${r.reminder_count}</span>` : ''} ${r.urgent_flagged ? '<span class="px-1.5 py-0.5 rounded bg-red-600 text-white font-bold">Urgent Attention</span>' : ''}</div>
          <p class="text-slate-800">${esc(r.question)}</p>
          <div class="flex gap-2"><input id="ir-inp-${r.id}" placeholder="Type your reply…" class="flex-1 border rounded px-2 py-1 bg-white"><button data-ir-send="${r.id}" class="px-3 py-1 rounded bg-blue-700 text-white font-bold">Reply</button></div>
        </div>`).join('')}`;
      box.querySelectorAll('[data-ir-send]').forEach((btn) => {
        btn.onclick = async () => {
          const rid = btn.dataset.irSend;
          const val = document.getElementById('ir-inp-' + rid)?.value.trim();
          if (!val) return;
          try {
            await api(`/api/info-requests/${rid}/respond`, { method: 'POST', body: JSON.stringify({ response: val }) });
            if (typeof toast === 'function') toast('Reply sent', 'The officer has received your response.', 'emer');
            renderInfoRequestsPanel();
          } catch (e) { alert(e.message); }
        };
      });
    } catch (_e) {}
  }

  async function renderTrackingExtensions() {
    if (typeof S === 'undefined' || !S || !Array.isArray(S.tickets)) return;
    const host = document.getElementById('trk-detail');
    if (!host) return;
    const t = S.tickets.find((x) => x.id === S.trackId);
    if (!t) return;
    const s = getSession();
    if (!s || !s.token) return;

    let card = document.getElementById('cs-ext-tracking-card');
    if (!card) {
      card = document.createElement('div');
      card.id = 'cs-ext-tracking-card';
      card.className = 'mt-4 p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3 text-xs';
      host.appendChild(card);
    }

    const vColor = t.evidenceVerdict === 'GREEN'
      ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
      : (t.evidenceVerdict === 'YELLOW'
          ? 'bg-amber-100 text-amber-800 border-amber-200'
          : (t.evidenceVerdict === 'RED' ? 'bg-red-100 text-red-800 border-red-200' : 'bg-slate-100 text-slate-600 border-slate-200'));

    let escHtml = '';
    try {
      const ed = await api(`/api/escalations/ticket/${encodeURIComponent(t.id)}`);
      const hist = ed.history || [];
      escHtml = `<div>
        <div class="font-bold text-slate-800 mb-1">Escalation Level: L${esc(ed.currentLevel)} · ${esc(ed.currentRoleLabel)} ${ed.humanInterventionRequired ? '<span class="ml-1 px-2 py-0.5 rounded-full bg-red-600 text-white">Human Admin Intervention</span>' : ''}</div>
        ${hist.length ? `<div class="space-y-1.5 border-l-2 border-slate-300 pl-3">${hist.map((h) => `<div><b>L${h.from_level} → L${h.to_level} (${esc(h.to_role_label)})</b> · ${esc(h.reason)} <span class="text-slate-400">(${esc(String(h.created_at || '').slice(0, 16).replace('T', ' '))})</span></div>`).join('')}</div>` : '<p class="text-slate-500">No escalations recorded — handling within normal channel.</p>'}
      </div>`;
    } catch (_e) {}

    const canDispute = s.role === 'citizen' && ['Pending Verification', 'Verified Fixed', 'Resolved'].includes(t.status);
    card.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="font-bold text-sm text-slate-900">Verification &amp; Escalation Status</span>
        <span class="px-2.5 py-0.5 rounded-full border font-bold ${vColor}">Evidence Check: ${esc(t.evidenceVerdict || 'Not uploaded yet')}</span>
      </div>
      ${t.evidenceReviewStatus === 'pending_review' ? '<p class="text-amber-800 font-semibold">Resolution evidence is flagged for human reviewer verification before final closure.</p>' : ''}
      ${escHtml}
      ${canDispute ? `<div class="pt-2 border-t border-slate-200 flex flex-wrap gap-2 items-center">
        <input id="cs-dispute-reason" placeholder="Why isn't this problem fixed? (keeps same Complaint ID)" class="flex-1 min-w-[200px] border rounded-lg px-2.5 py-1.5 bg-white">
        <button id="cs-dispute-btn" type="button" class="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold">Dispute &amp; Reopen</button>
      </div>` : ''}`;

    const dbBtn = document.getElementById('cs-dispute-btn');
    if (dbBtn) {
      dbBtn.onclick = async () => {
        const reason = document.getElementById('cs-dispute-reason')?.value.trim() || '';
        if (reason.length < 5) { alert('Please enter a short reason (at least 5 characters).'); return; }
        try {
          await api(`/api/complaints/${encodeURIComponent(t.id)}/dispute`, { method: 'POST', body: JSON.stringify({ reason }) });
          if (typeof toast === 'function') toast('Complaint reopened', `${t.id} kept its original ID and was escalated.`, 'amber');
          if (window.CivicSetuAPI?.hydrateFromBackend) await window.CivicSetuAPI.hydrateFromBackend();
        } catch (err) { alert(err.message); }
      };
    }
  }

  function init() {
    hookOfflineQueue();
    renderConnectivityBar();
    renderInfoRequestsPanel();
    window.addEventListener('online', () => { renderConnectivityBar(); flushQueue(); });
    window.addEventListener('offline', renderConnectivityBar);
    if (typeof window.renderAll === 'function' && !window._extCitizenHooked) {
      const orig = window.renderAll;
      window.renderAll = function () {
        const out = orig.apply(this, arguments);
        renderConnectivityBar();
        renderTrackingExtensions();
        return out;
      };
      window._extCitizenHooked = true;
    }
    if (navigator.onLine) flushQueue();
  }

  window.CivicSetuExtensionsCitizen = { queueOfflineSubmission, flushQueue, renderInfoRequestsPanel, renderTrackingExtensions };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(init, 350));
  else setTimeout(init, 350);
})();
