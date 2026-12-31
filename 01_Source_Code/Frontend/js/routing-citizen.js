/**
 * CivicSetu — Authoritative Citizen Category Loader
 * Loads all active categories (C001-C050) from GET /api/routing/categories
 * into the citizen registration form and ensures the selected category_id
 * is submitted to POST /api/complaints so the backend performs strict routing.
 */
(() => {
  let directory = { categories: [], departments: [] };

  function esc(v) {
    return String(v ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  async function loadCategories() {
    try {
      const r = await fetch('/api/routing/categories');
      if (!r.ok) return;
      const d = await r.json();
      if (!d.ok || !Array.isArray(d.categories) || !d.categories.length) return;
      directory = d;
      populateCategoryDropdown();
    } catch (_e) {
      // Non-fatal; existing dropdown options remain usable if offline
    }
  }

  function populateCategoryDropdown() {
    const sel = document.getElementById('in-category');
    if (!sel || !directory.categories.length) return;
    const prev = sel.value;

    const groups = new Map();
    for (const c of directory.categories) {
      const g = c.category || 'Other Civic Services';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(c);
    }

    const html = ['<option value="">— Select Complaint Category (50 Official Categories) —</option>'];
    for (const [groupName, items] of groups.entries()) {
      html.push(`<optgroup label="${esc(groupName)}">`);
      for (const c of items) {
        const label = `${c.category_id} · ${c.subcategory} → ${c.responsible_department}`;
        html.push(
          `<option value="${esc(c.category_id)}" data-category-id="${esc(c.category_id)}" data-category="${esc(c.category)}" data-subcategory="${esc(c.subcategory)}" data-dept="${esc(c.responsible_department)}">${esc(label)}</option>`
        );
      }
      html.push('</optgroup>');
    }
    sel.innerHTML = html.join('');
    if (prev && [...sel.options].some((o) => o.value === prev)) sel.value = prev;

    // Show live hint of responsible department below the dropdown
    let hint = document.getElementById('routing-cat-hint');
    if (!hint) {
      hint = document.createElement('p');
      hint.id = 'routing-cat-hint';
      hint.className = 'text-xs text-slate-600 mt-1';
      sel.parentElement.appendChild(hint);
    }
    const updateHint = () => {
      const opt = sel.selectedOptions[0];
      const cid = opt?.getAttribute('data-category-id');
      if (!cid) {
        hint.textContent = 'Select a category and CivicSetu automatically routes your complaint to the mapped department and active officer.';
        return;
      }
      const cat = directory.categories.find((x) => x.category_id === cid);
      if (!cat) return;
      hint.innerHTML = `Auto-routes to: <b class="text-slate-900">${esc(cat.responsible_department)}</b> (${esc(cat.responsible_department_id)}) · SLA: <b>${esc(cat.sla_days)}d</b>${cat.sensitive ? ' · <span class="text-amber-700 font-semibold">Protected / Human Review</span>' : ''}`;
      // Sync policy-ui category dropdown if present
      const polCat = document.getElementById('policy-cat-id');
      if (polCat && [...polCat.options].some((o) => o.value === cid)) {
        polCat.value = cid;
        polCat.dispatchEvent(new Event('change'));
      }
    };
    sel.addEventListener('change', updateHint);
    updateHint();
  }

  function hookRegister() {
    if (!window.CivicSetuAPI || window.CivicSetuAPI._routingHooked) return;
    const orig = window.CivicSetuAPI.registerComplaint;
    window.CivicSetuAPI.registerComplaint = async function (payload) {
      const sel = document.getElementById('in-category');
      const opt = sel && sel.selectedOptions ? sel.selectedOptions[0] : null;
      const cid = opt && opt.getAttribute('data-category-id');
      const enriched = Object.assign({}, payload);
      if (cid) {
        enriched.categoryId = cid;
        enriched.category = opt.getAttribute('data-category') || enriched.category;
        enriched.subcategory = opt.getAttribute('data-subcategory') || enriched.subcategory;
      }
      return orig.call(this, enriched);
    };
    window.CivicSetuAPI._routingHooked = true;
  }

  window.CivicSetuRoutingCitizen = {
    getDirectory: () => directory,
    reload: loadCategories
  };

  function init() {
    hookRegister();
    loadCategories();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(init, 250));
  else setTimeout(init, 250);
})();
