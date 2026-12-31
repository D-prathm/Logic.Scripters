/**
 * CivicSetu — Extensions 04, 05, 06 & 07 Admin / Commissioner Console
 *  - Ext 04: Evidence Verification & Human Review queue (Approve / Request Resubmit)
 *  - Ext 05: Silent Citizen Reminder trigger
 *  - Ext 06: Recurring Hotspots & Duplicate Incident Clustering dashboard (live DB scan)
 *  - Ext 07: Multi-Level Escalation Monitor (L1->L2->L3->L4) + Simulated Clock for demos
 */
(() => {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
  const getSession = () => { try { return JSON.parse(sessionStorage.getItem('ct_demo_user') || 'null'); } catch { return null; } };

  async function api(url, opts = {}) {
    const s = getSession();
    if (!s || !s.token) throw new Error('Sign in as Commissioner first.');
    const r = await fetch(url, {
      ...opts,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.token, ...(opts.headers || {}) }
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.ok) throw new Error(d.error || `HTTP ${r.status}`);
    return d;
  }

  function show(id, text, ok = true) {
    const el = document.getElementById(id);
    if (!el) return;
    el.className = `px-3 py-2 rounded-lg text-xs font-semibold ${ok ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'}`;
    el.textContent = text;
    el.classList.remove('hidden');
  }

  async function loadEvidence() {
    const host = document.getElementById('ext-ev-rows');
    if (!host) return;
    try {
      const d = await api('/api/evidence/verifications');
      const rows = d.verifications || [];
      host.innerHTML = rows.map((v) => {
        const badge = v.verdict === 'GREEN' ? 'bg-emerald-100 text-emerald-800' : (v.verdict === 'YELLOW' ? 'bg-amber-100 text-amber-800' : 'bg-red-100 text-red-800');
        const findings = (Array.isArray(v.findings) ? v.findings : []).map((f) => esc(f.message)).join(' · ');
        return `<tr class="border-b text-xs align-top">
          <td class="p-2"><b class="font-mono text-blue-800">${esc(v.complaint_id || v.ticket_id)}</b><div class="text-slate-500">${esc(v.department || '')}</div></td>
          <td class="p-2"><span class="px-2 py-0.5 rounded-full font-bold ${badge}">${esc(v.verdict)} (${esc(v.confidence)}%)</span>${v.gps_distance_meters !== null ? `<div class="text-slate-500 mt-1">GPS Δ: ${esc(v.gps_distance_meters)}m</div>` : ''}<div class="text-slate-500">Time: ${esc(v.timestamp_status)}</div></td>
          <td class="p-2">${findings || 'Consistent.'}</td>
          <td class="p-2 space-y-1">
            <div class="font-bold">${esc(v.review_status)}</div>
            ${v.review_status === 'pending_review' ? `<button data-ev-act="approved" data-ev-id="${v.id}" class="px-2 py-1 rounded bg-emerald-700 text-white font-bold">Approve</button> <button data-ev-act="rejected_resubmit" data-ev-id="${v.id}" class="px-2 py-1 rounded bg-red-600 text-white font-bold">Request Resubmit</button>` : ''}
          </td>
        </tr>`;
      }).join('') || '<tr><td colspan="4" class="p-3 text-slate-500 text-center text-xs">No resolution evidence verifications yet.</td></tr>';

      host.querySelectorAll('[data-ev-act]').forEach((b) => {
        b.onclick = async () => {
          const notes = window.prompt('Reviewer notes:') || '';
          try {
            await api(`/api/evidence/verifications/${b.dataset.evId}/review`, { method: 'PATCH', body: JSON.stringify({ review_status: b.dataset.evAct, review_notes: notes }) });
            show('ext-ev-msg', `Saved human review: ${b.dataset.evAct}`);
            loadEvidence();
          } catch (err) { show('ext-ev-msg', err.message, false); }
        };
      });
    } catch (_e) {}
  }

  async function loadHotspots() {
    const hsHost = document.getElementById('ext-hs-rows');
    const clHost = document.getElementById('ext-cl-rows');
    if (!hsHost || !clHost) return;
    try {
      const d = await api('/api/admin/hotspots');
      hsHost.innerHTML = (d.hotspots || []).map((h) => `<tr class="border-b text-xs align-top">
        <td class="p-2"><b>${esc(h.title)}</b><div class="text-slate-500 font-mono">${esc((h.complaint_ids || []).join(', '))}</div></td>
        <td class="p-2"><span class="px-2 py-0.5 rounded-full font-bold ${h.confidence_label === 'HIGH' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}">${esc(h.confidence_label)} (${esc(h.confidence_score)}%)</span></td>
        <td class="p-2"><div><b>Possible cause:</b> ${esc(h.possible_root_cause)}</div><div class="text-slate-600 mt-1"><b>Recommended action:</b> ${esc(h.recommended_preventive_action)}</div><div class="text-[10px] text-slate-400 italic mt-0.5">AI hypothesis — requires officer confirmation</div></td>
        <td class="p-2 space-y-1"><div class="font-bold">${esc(h.status)}</div><select data-hs-sel="${h.id}" class="border rounded px-1.5 py-1 bg-white text-[11px]"><option value="confirmed_by_officer">Confirm</option><option value="inspection_scheduled">Schedule Inspection</option><option value="resolved">Resolved</option><option value="false_positive">False Positive</option></select><button data-hs-save="${h.id}" class="block px-2 py-0.5 rounded bg-slate-900 text-white font-bold text-[11px]">Save</button></td>
      </tr>`).join('') || '<tr><td colspan="4" class="p-3 text-slate-500 text-center text-xs">No recurring hotspots detected yet. Click "Run Live Scan" above.</td></tr>';

      clHost.innerHTML = (d.clusters || []).map((c) => `<tr class="border-b text-xs">
        <td class="p-2"><span class="px-2 py-0.5 rounded-full font-bold ${c.cluster_type === 'recurring_hotspot' ? 'bg-red-100 text-red-800' : 'bg-blue-100 text-blue-800'}">${c.cluster_type === 'recurring_hotspot' ? 'Scenario B: Recurring Hotspot' : 'Scenario A: Duplicate Incident'}</span></td>
        <td class="p-2">${esc(c.category)} · ${esc(c.ward)}</td>
        <td class="p-2 font-bold">${c.complaint_count} reports (${c.prior_repair_count} prior repairs · ${c.span_days}d span)</td>
        <td class="p-2 font-mono">${esc((c.complaint_ids || []).join(', '))}</td>
      </tr>`).join('') || '<tr><td colspan="4" class="p-3 text-slate-500 text-center text-xs">No clusters detected yet.</td></tr>';

      hsHost.querySelectorAll('[data-hs-save]').forEach((b) => {
        b.onclick = async () => {
          const id = b.dataset.hsSave;
          const st = hsHost.querySelector(`[data-hs-sel="${id}"]`)?.value;
          try {
            await api(`/api/admin/hotspots/${id}/review`, { method: 'PATCH', body: JSON.stringify({ status: st }) });
            show('ext-hs-msg', `Hotspot #${id} updated to ${st}.`);
            loadHotspots();
          } catch (err) { show('ext-hs-msg', err.message, false); }
        };
      });
    } catch (_e) {}
  }

  async function loadEscalations() {
    const host = document.getElementById('ext-esc-rows');
    if (!host) return;
    try {
      const d = await api('/api/admin/escalations');
      host.innerHTML = (d.events || []).map((e) => `<tr class="border-b text-xs">
        <td class="p-2 font-mono font-bold text-blue-800">${esc(e.complaint_id || e.ticket_id)}</td>
        <td class="p-2 font-bold ${e.human_intervention_flagged ? 'text-red-700' : 'text-slate-800'}">L${e.from_level} → L${e.to_level} (${esc(e.to_role_label)})${e.simulated_clock ? ' <span class="px-1 rounded bg-purple-100 text-purple-800">SIM</span>' : ''}</td>
        <td class="p-2">${esc(e.trigger_type)} · ${esc(e.reason)}</td>
        <td class="p-2 text-slate-500">${esc(String(e.created_at || '').slice(0, 16).replace('T', ' '))}</td>
      </tr>`).join('') || '<tr><td colspan="4" class="p-3 text-slate-500 text-center text-xs">No L1–L4 escalations recorded yet.</td></tr>';
    } catch (_e) {}
  }

  function init() {
    const s = getSession();
    if (!s || s.role !== 'senior') return;
    loadEvidence();
    loadHotspots();
    loadEscalations();

    const scanBtn = document.getElementById('ext-hs-scan-btn');
    if (scanBtn) scanBtn.onclick = async () => {
      try {
        const d = await api('/api/admin/hotspots/scan', { method: 'POST' });
        show('ext-hs-msg', `Scanned ${d.summary.totalTicketsAnalyzed} complaints: ${d.summary.duplicateIncidentClusters} duplicate cluster(s), ${d.summary.recurringHotspots} recurring hotspot(s).`);
        loadHotspots();
      } catch (err) { show('ext-hs-msg', err.message, false); }
    };

    const simBtn = document.getElementById('ext-esc-sim-btn');
    if (simBtn) simBtn.onclick = async () => {
      const val = document.getElementById('ext-esc-sim-date')?.value;
      const tid = document.getElementById('ext-esc-sim-tid')?.value.trim() || undefined;
      if (!val) { show('ext-esc-msg', 'Choose a simulated future date/time first.', false); return; }
      try {
        const d = await api('/api/admin/escalations/simulate-clock', {
          method: 'POST',
          body: JSON.stringify({ simulatedNow: new Date(val).toISOString(), ticketId: tid })
        });
        show('ext-esc-msg', `Simulated clock ${d.simulatedNow.slice(0, 16).replace('T', ' ')}: escalated ${d.escalatedCount} complaint(s).`);
        loadEscalations();
      } catch (err) { show('ext-esc-msg', err.message, false); }
    };

    const remBtn = document.getElementById('ext-rem-btn');
    if (remBtn) remBtn.onclick = async () => {
      try {
        const d = await api('/api/admin/reminders/process', { method: 'POST', body: JSON.stringify({ minHours: 0 }) });
        show('ext-esc-msg', `Processed silent citizen reminders: ${d.reminded.length} reminded, ${d.flaggedUrgent.length} flagged urgent.`);
      } catch (err) { show('ext-esc-msg', err.message, false); }
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(init, 250));
  else setTimeout(init, 250);
})();
