/**
 * CivicSetu — Admin Automated Routing, Departments, Categories & Officer Management Console
 * Mounted inside frontend/commissioner-dashboard.html.
 * All mutations hit authenticated admin-only backend routes (/api/admin/*).
 */
(() => {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  const getSession = () => {
    try { return JSON.parse(sessionStorage.getItem('ct_demo_user') || 'null'); } catch { return null; }
  };

  let overview = { departments: [], categories: [], officers: [], needsAttention: [] };
  let activeTab = 'attention';

  async function api(path, opts = {}) {
    const s = getSession();
    if (!s || !s.token) throw new Error('Sign in as Commissioner first.');
    const r = await fetch(path, {
      ...opts,
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + s.token,
        ...(opts.headers || {})
      }
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.ok) throw new Error(d.error || `Request failed (${r.status})`);
    return d;
  }

  function showMsg(text, ok = true) {
    const el = document.getElementById('rt-msg');
    if (!el) return;
    el.className = `px-3 py-2 rounded-lg text-xs font-semibold ${ok ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'}`;
    el.textContent = text;
    el.classList.remove('hidden');
  }

  async function loadOverview() {
    try {
      const d = await api('/api/admin/routing/overview');
      overview = d;
      render();
    } catch (err) {
      showMsg(err.message, false);
    }
  }

  function deptOptions(selectedId) {
    return overview.departments
      .map((d) => `<option value="${esc(d.department_id)}" ${d.department_id === selectedId ? 'selected' : ''}>${esc(d.department_id)} · ${esc(d.department_name)}${d.active ? '' : ' (Inactive)'}</option>`)
      .join('');
  }

  function activeOfficerOptions(deptId, selectedId) {
    const list = overview.officers.filter((o) => o.active && (!deptId || o.department_id === deptId));
    if (!list.length) return '<option value="">No active officer in this department</option>';
    return ['<option value="">Auto-pick lowest workload</option>']
      .concat(list.map((o) => `<option value="${esc(o.staff_id)}" ${o.staff_id === selectedId ? 'selected' : ''}>${esc(o.staff_id)} · ${esc(o.name)} (${o.pending_complaints} pending)</option>`))
      .join('');
  }

  function render() {
    const section = document.getElementById('routing-admin-section');
    if (!section) return;

    const totalDepts = overview.departments.length;
    const totalCats = overview.categories.length;
    const activeOfficers = overview.officers.filter((o) => o.active).length;
    const attnCount = overview.needsAttention.length;

    const kpis = document.getElementById('rt-kpis');
    if (kpis) {
      kpis.innerHTML = [
        ['Departments', totalDepts, 'text-slate-900'],
        ['Categories Mapped', totalCats, 'text-blue-800'],
        ['Active Officers', `${activeOfficers}/${overview.officers.length}`, 'text-emerald-700'],
        ['Needs Routing Review', attnCount, attnCount ? 'text-red-700' : 'text-emerald-700']
      ].map(([l, v, c]) => `<div class="rounded-xl bg-slate-50 border border-slate-200 p-3"><div class="text-xs font-semibold uppercase text-slate-500">${esc(l)}</div><div class="text-2xl font-extrabold mt-0.5 ${c}">${esc(v)}</div></div>`).join('');
    }

    document.querySelectorAll('[data-rt-tab]').forEach((btn) => {
      const on = btn.dataset.rtTab === activeTab;
      btn.className = `px-3 py-1.5 rounded-lg text-xs font-bold border transition ${on ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'}`;
    });

    const host = document.getElementById('rt-panel');
    if (!host) return;

    if (activeTab === 'attention') {
      host.innerHTML = `
        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead><tr class="text-left border-b text-xs uppercase text-slate-500"><th class="p-2">Complaint</th><th class="p-2">Status / Issue</th><th class="p-2">Assign Department</th><th class="p-2">Assign Active Officer</th><th class="p-2">Reason &amp; Action</th></tr></thead>
            <tbody>
              ${overview.needsAttention.map((t) => `
                <tr class="border-b align-top" data-attn-row="${esc(t.id)}">
                  <td class="p-2"><b class="font-mono text-blue-800">${esc(t.complaint_id || t.id)}</b><div class="text-xs text-slate-700">${esc(t.summary)}</div><div class="text-[11px] text-slate-500">${esc(t.ward || '')} · ${esc(t.category_id || t.category || 'Uncategorized')}</div></td>
                  <td class="p-2 text-xs"><span class="px-2 py-0.5 rounded-full font-bold ${t.assignment_status === 'PENDING_ADMIN_REVIEW' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}">${esc(t.assignment_status || 'UNASSIGNED')}</span><div class="text-slate-600 mt-1">${esc(t.routing_error || 'No officer assigned')}</div></td>
                  <td class="p-2"><select data-ra-dept="${esc(t.id)}" class="border rounded px-2 py-1 text-xs bg-white w-52">${deptOptions(t.department_id)}</select></td>
                  <td class="p-2"><select data-ra-off="${esc(t.id)}" class="border rounded px-2 py-1 text-xs bg-white w-52">${activeOfficerOptions(t.department_id, '')}</select></td>
                  <td class="p-2 space-y-1"><input data-ra-reason="${esc(t.id)}" placeholder="Reason for assignment" class="border rounded px-2 py-1 text-xs w-44 bg-white"><button data-ra-go="${esc(t.id)}" class="block px-3 py-1 rounded bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold">Assign Now</button></td>
                </tr>`).join('') || '<tr><td colspan="5" class="p-4 text-center text-emerald-700 text-sm font-semibold">All complaints are currently routed to departments and active officers.</td></tr>'}
            </tbody>
          </table>
        </div>`;
    } else if (activeTab === 'departments') {
      host.innerHTML = `
        <form id="rt-add-dept" class="grid sm:grid-cols-4 gap-2 p-3 rounded-xl bg-slate-50 border text-xs mb-3">
          <input id="rt-d-id" required placeholder="Dept ID (e.g. D029)" class="border rounded px-2 py-1.5 bg-white">
          <input id="rt-d-name" required placeholder="Department Name" class="border rounded px-2 py-1.5 bg-white">
          <input id="rt-d-scope" placeholder="Service scope" class="border rounded px-2 py-1.5 bg-white">
          <button type="submit" class="px-3 py-1.5 rounded bg-slate-900 text-white font-bold">+ Add Department</button>
        </form>
        <div class="overflow-x-auto"><table class="w-full text-sm">
          <thead><tr class="text-left border-b text-xs uppercase text-slate-500"><th class="p-2">ID</th><th class="p-2">Department Name</th><th class="p-2">Scope</th><th class="p-2">Total Complaints</th><th class="p-2">Pending</th><th class="p-2">Active Officers</th><th class="p-2">Status</th></tr></thead>
          <tbody>
            ${overview.departments.map((d) => `<tr class="border-b"><td class="p-2 font-mono font-bold">${esc(d.department_id)}</td><td class="p-2 font-semibold">${esc(d.department_name)}</td><td class="p-2 text-xs text-slate-600">${esc(d.service_scope || '—')}</td><td class="p-2 font-bold">${d.total_complaints}</td><td class="p-2 text-amber-700 font-semibold">${d.pending_complaints}</td><td class="p-2 text-emerald-700 font-semibold">${d.active_officers}</td><td class="p-2"><span class="px-2 py-0.5 rounded-full text-xs font-bold ${d.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'}">${d.active ? 'Active' : 'Inactive'}</span></td></tr>`).join('')}
          </tbody>
        </table></div>`;
    } else if (activeTab === 'categories') {
      host.innerHTML = `
        <p class="text-xs text-slate-600 mb-2">Changing a category's mapped department applies to <b>new complaints only</b>. Historical complaints preserve their original assignment and audit trail.</p>
        <form id="rt-add-cat" class="grid sm:grid-cols-6 gap-2 p-3 rounded-xl bg-slate-50 border text-xs mb-3">
          <input id="rt-c-id" required placeholder="ID (e.g. C051)" class="border rounded px-2 py-1.5 bg-white">
          <input id="rt-c-cat" required placeholder="Category Group" class="border rounded px-2 py-1.5 bg-white">
          <input id="rt-c-sub" required placeholder="Subcategory" class="border rounded px-2 py-1.5 bg-white">
          <select id="rt-c-dept" required class="border rounded px-2 py-1.5 bg-white">${deptOptions('')}</select>
          <input id="rt-c-sla" type="number" min="1" value="3" placeholder="SLA days" class="border rounded px-2 py-1.5 bg-white">
          <button type="submit" class="px-3 py-1.5 rounded bg-blue-700 text-white font-bold">+ Add Category</button>
        </form>
        <div class="overflow-x-auto max-h-[520px]"><table class="w-full text-sm">
          <thead><tr class="text-left border-b text-xs uppercase text-slate-500 sticky top-0 bg-white"><th class="p-2">ID</th><th class="p-2">Category / Subcategory</th><th class="p-2">Mapped Department</th><th class="p-2">SLA</th><th class="p-2">Priority</th><th class="p-2">Save</th></tr></thead>
          <tbody>
            ${overview.categories.map((c) => `<tr class="border-b"><td class="p-2 font-mono font-bold text-xs">${esc(c.category_id)}</td><td class="p-2 text-xs"><div class="font-semibold">${esc(c.subcategory)}</div><div class="text-slate-500">${esc(c.category)}</div></td><td class="p-2"><select data-cm-dept="${esc(c.category_id)}" class="border rounded px-2 py-1 text-xs bg-white w-56">${deptOptions(c.responsible_department_id)}</select></td><td class="p-2 text-xs">${c.sla_days}d</td><td class="p-2 text-xs font-bold">${esc(c.default_priority)}</td><td class="p-2"><button data-cm-save="${esc(c.category_id)}" class="px-2.5 py-1 rounded border border-blue-300 bg-blue-50 text-blue-800 text-xs font-bold">Update</button></td></tr>`).join('')}
          </tbody>
        </table></div>`;
    } else if (activeTab === 'officers') {
      host.innerHTML = `
        <form id="rt-add-off" class="grid sm:grid-cols-6 gap-2 p-3 rounded-xl bg-slate-50 border text-xs mb-3">
          <input id="rt-o-id" required placeholder="Staff ID (AMC-FO-1005)" class="border rounded px-2 py-1.5 bg-white">
          <input id="rt-o-name" required placeholder="Officer Name" class="border rounded px-2 py-1.5 bg-white">
          <select id="rt-o-dept" required class="border rounded px-2 py-1.5 bg-white">${deptOptions('')}</select>
          <input id="rt-o-des" placeholder="Designation" value="Field Officer" class="border rounded px-2 py-1.5 bg-white">
          <input id="rt-o-ward" placeholder="Ward pattern (optional)" class="border rounded px-2 py-1.5 bg-white">
          <button type="submit" class="px-3 py-1.5 rounded bg-emerald-700 text-white font-bold">+ Add Officer</button>
        </form>
        <div class="overflow-x-auto max-h-[520px]"><table class="w-full text-sm">
          <thead><tr class="text-left border-b text-xs uppercase text-slate-500 sticky top-0 bg-white"><th class="p-2">Officer ID</th><th class="p-2">Name / Designation</th><th class="p-2">Department</th><th class="p-2">Pending</th><th class="p-2">Total</th><th class="p-2">Status</th><th class="p-2">Actions</th></tr></thead>
          <tbody>
            ${overview.officers.map((o) => `<tr class="border-b"><td class="p-2 font-mono font-bold text-xs">${esc(o.staff_id)}</td><td class="p-2 text-xs"><div class="font-semibold">${esc(o.name)}</div><div class="text-slate-500">${esc(o.designation || 'Officer')}${o.ward_pattern ? ` · Ward: ${esc(o.ward_pattern)}` : ''}</div></td><td class="p-2"><select data-of-dept="${esc(o.staff_id)}" class="border rounded px-2 py-1 text-xs bg-white w-52">${deptOptions(o.department_id)}</select></td><td class="p-2 font-bold text-amber-700">${o.pending_complaints}</td><td class="p-2 text-slate-700">${o.total_assigned}</td><td class="p-2"><span class="px-2 py-0.5 rounded-full text-xs font-bold ${o.active ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}">${o.active ? 'Active' : 'Inactive'}</span></td><td class="p-2 flex flex-wrap gap-1"><button data-of-save="${esc(o.staff_id)}" class="px-2 py-1 rounded border border-blue-300 bg-blue-50 text-blue-800 text-xs font-bold">Save Dept</button><button data-of-toggle="${esc(o.staff_id)}" data-next-active="${o.active ? 'false' : 'true'}" class="px-2 py-1 rounded border text-xs font-bold ${o.active ? 'border-red-300 text-red-700 hover:bg-red-50' : 'border-emerald-300 text-emerald-700 hover:bg-emerald-50'}">${o.active ? 'Deactivate' : 'Activate'}</button></td></tr>`).join('')}
          </tbody>
        </table></div>`;
    }
  }

  function bindEvents() {
    const section = document.getElementById('routing-admin-section');
    if (!section) return;

    section.addEventListener('click', async (e) => {
      const tabBtn = e.target.closest('[data-rt-tab]');
      if (tabBtn) { activeTab = tabBtn.dataset.rtTab; render(); return; }

      const raBtn = e.target.closest('[data-ra-go]');
      if (raBtn) {
        const tid = raBtn.dataset.raGo;
        const deptId = section.querySelector(`[data-ra-dept="${CSS.escape(tid)}"]`)?.value || '';
        const offId = section.querySelector(`[data-ra-off="${CSS.escape(tid)}"]`)?.value || '';
        const reason = section.querySelector(`[data-ra-reason="${CSS.escape(tid)}"]`)?.value.trim() || 'Admin routing review';
        try {
          await api(`/api/admin/complaints/${encodeURIComponent(tid)}/reassign`, {
            method: 'POST',
            body: JSON.stringify({ department_id: deptId || undefined, officer_staff_id: offId || undefined, reason })
          });
          showMsg(`Complaint ${tid} reassigned successfully.`);
          await loadOverview();
          if (typeof window.load === 'function') window.load();
        } catch (err) { showMsg(err.message, false); }
        return;
      }

      const cmBtn = e.target.closest('[data-cm-save]');
      if (cmBtn) {
        const cid = cmBtn.dataset.cmSave;
        const deptId = section.querySelector(`[data-cm-dept="${CSS.escape(cid)}"]`)?.value;
        try {
          const d = await api(`/api/admin/categories/${encodeURIComponent(cid)}`, {
            method: 'PUT',
            body: JSON.stringify({ responsible_department_id: deptId })
          });
          showMsg(d.note || `Category ${cid} mapping updated.`);
          await loadOverview();
        } catch (err) { showMsg(err.message, false); }
        return;
      }

      const ofSave = e.target.closest('[data-of-save]');
      if (ofSave) {
        const sid = ofSave.dataset.ofSave;
        const deptId = section.querySelector(`[data-of-dept="${CSS.escape(sid)}"]`)?.value;
        try {
          await api(`/api/admin/officers/${encodeURIComponent(sid)}`, {
            method: 'PUT',
            body: JSON.stringify({ department_id: deptId })
          });
          showMsg(`Officer ${sid} department updated.`);
          await loadOverview();
        } catch (err) { showMsg(err.message, false); }
        return;
      }

      const ofToggle = e.target.closest('[data-of-toggle]');
      if (ofToggle) {
        const sid = ofToggle.dataset.ofToggle;
        const nextActive = ofToggle.dataset.nextActive === 'true';
        try {
          await api(`/api/admin/officers/${encodeURIComponent(sid)}`, {
            method: 'PUT',
            body: JSON.stringify({ active: nextActive })
          });
          showMsg(`Officer ${sid} ${nextActive ? 'activated' : 'deactivated (blocked from new assignments)'}.`);
          await loadOverview();
        } catch (err) { showMsg(err.message, false); }
        return;
      }
    });

    section.addEventListener('change', (e) => {
      const dSel = e.target.closest('[data-ra-dept]');
      if (dSel) {
        const tid = dSel.dataset.raDept;
        const oSel = section.querySelector(`[data-ra-off="${CSS.escape(tid)}"]`);
        if (oSel) oSel.innerHTML = activeOfficerOptions(dSel.value, '');
      }
    });

    section.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        if (e.target.id === 'rt-add-dept') {
          await api('/api/admin/departments', {
            method: 'POST',
            body: JSON.stringify({
              department_id: document.getElementById('rt-d-id').value.trim(),
              department_name: document.getElementById('rt-d-name').value.trim(),
              service_scope: document.getElementById('rt-d-scope').value.trim()
            })
          });
          showMsg('Department added.');
          await loadOverview();
        } else if (e.target.id === 'rt-add-cat') {
          await api('/api/admin/categories', {
            method: 'POST',
            body: JSON.stringify({
              category_id: document.getElementById('rt-c-id').value.trim(),
              category: document.getElementById('rt-c-cat').value.trim(),
              subcategory: document.getElementById('rt-c-sub').value.trim(),
              responsible_department_id: document.getElementById('rt-c-dept').value,
              sla_days: Number(document.getElementById('rt-c-sla').value) || 3
            })
          });
          showMsg('Category added and mapped.');
          await loadOverview();
        } else if (e.target.id === 'rt-add-off') {
          await api('/api/admin/officers', {
            method: 'POST',
            body: JSON.stringify({
              staff_id: document.getElementById('rt-o-id').value.trim(),
              name: document.getElementById('rt-o-name').value.trim(),
              department_id: document.getElementById('rt-o-dept').value,
              designation: document.getElementById('rt-o-des').value.trim() || 'Field Officer',
              ward_pattern: document.getElementById('rt-o-ward').value.trim() || null
            })
          });
          showMsg('Officer created and linked to department.');
          await loadOverview();
        }
      } catch (err) {
        showMsg(err.message, false);
      }
    });
  }

  function init() {
    bindEvents();
    const s = getSession();
    if (s && s.role === 'senior') loadOverview();
    const refreshBtn = document.getElementById('rt-refresh');
    if (refreshBtn) refreshBtn.onclick = loadOverview;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(init, 200));
  else setTimeout(init, 200);
})();
