/**
 * CivicSetu — Extensions 04 & 05 Officer Workspace Integration
 *  - Displays Evidence Verification feedback (GREEN / YELLOW / RED) for assigned complaints
 *  - Lets officers request additional info from silent citizens (real notification)
 */
(() => {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
  const getSession = () => { try { return JSON.parse(sessionStorage.getItem('ct_demo_user') || 'null'); } catch { return null; } };

  async function api(url, opts = {}) {
    const s = getSession();
    if (!s || !s.token) throw new Error('Sign in required');
    const r = await fetch(url, {
      ...opts,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.token, ...(opts.headers || {}) }
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.ok) throw new Error(d.error || `HTTP ${r.status}`);
    return d;
  }

  async function loadEvidencePanel() {
    const host = document.getElementById('ext-officer-ev-rows');
    if (!host) return;
    try {
      const d = await api('/api/evidence/verifications');
      const rows = d.verifications || [];
      host.innerHTML = rows.map((v) => {
        const badge = v.verdict === 'GREEN' ? 'bg-emerald-100 text-emerald-800' : (v.verdict === 'YELLOW' ? 'bg-amber-100 text-amber-800' : 'bg-red-100 text-red-800');
        const findings = (Array.isArray(v.findings) ? v.findings : []).map((f) => esc(f.message)).join(' · ');
        return `<tr class="border-b text-xs align-top">
          <td class="p-2 font-mono font-bold text-blue-800">${esc(v.complaint_id || v.ticket_id)}</td>
          <td class="p-2"><span class="px-2 py-0.5 rounded-full font-bold ${badge}">${esc(v.verdict)} (${esc(v.confidence)}%)</span></td>
          <td class="p-2">${findings || 'Evidence appears consistent.'}</td>
          <td class="p-2 font-semibold">${esc(v.review_status)}</td>
        </tr>`;
      }).join('') || '<tr><td colspan="4" class="p-3 text-slate-500 text-center text-xs">No resolution evidence verifications recorded yet.</td></tr>';
    } catch (_e) {}
  }

  function bindRequestInfoForm() {
    const form = document.getElementById('ext-officer-req-form');
    if (!form) return;
    form.onsubmit = async (e) => {
      e.preventDefault();
      const tid = document.getElementById('ext-req-tid')?.value.trim();
      const question = document.getElementById('ext-req-q')?.value.trim();
      const msg = document.getElementById('ext-req-msg');
      try {
        await api(`/api/complaints/${encodeURIComponent(tid)}/request-info`, { method: 'POST', body: JSON.stringify({ question }) });
        if (msg) { msg.className = 'text-xs font-semibold text-emerald-700'; msg.textContent = 'Notification sent to citizen.'; }
        form.reset();
      } catch (err) {
        if (msg) { msg.className = 'text-xs font-semibold text-red-700'; msg.textContent = err.message; }
      }
    };
  }

  function init() {
    loadEvidencePanel();
    bindRequestInfoForm();
    const btn = document.getElementById('ext-officer-ev-refresh');
    if (btn) btn.onclick = loadEvidencePanel;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(init, 300));
  else setTimeout(init, 300);
})();
