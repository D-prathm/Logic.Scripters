/**
 * CivicSetu — Task 2: AI-Powered Citizen Complaint Image Relevance Verification UI
 *
 * Calls POST /api/evidence/verify-image (real backend Gemini Vision model).
 * Never stores rejected evidence unnecessarily; never exposes API keys;
 * never trusts client-generated verification verdicts.
 */
(() => {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
  const getSession = () => { try { return JSON.parse(sessionStorage.getItem('ct_demo_user') || 'null'); } catch { return null; } };
  const verifiedHashes = new Map(); // sha/url-key -> latest server result

  function ensureBox() {
    let box = document.getElementById('cs-img-verify-box');
    const anchor = document.getElementById('form-photos') || document.getElementById('proof-prev');
    if (!box && anchor && anchor.parentElement) {
      box = document.createElement('div');
      box.id = 'cs-img-verify-box';
      box.className = 'mt-2 space-y-2';
      anchor.after(box);
    }
    return box;
  }

  function currentContext() {
    const catSel = document.getElementById('in-category');
    const catOpt = catSel && catSel.selectedOptions ? catSel.selectedOptions[0] : null;
    const category = catOpt ? (catOpt.getAttribute('data-subcategory') || catOpt.textContent || catSel.value) : (catSel?.value || '');
    const title = document.getElementById('in-title')?.value.trim() || '';
    const text = document.getElementById('in-text')?.value.trim() || '';
    return {
      category: String(category || 'Civic issue').trim(),
      description: [title, text].filter(Boolean).join('. ')
    };
  }

  function renderResultCard(res, photoIdx) {
    const box = ensureBox();
    if (!box) return;
    if (!res) { box.innerHTML = ''; return; }

    let style = 'bg-amber-50 border-amber-300 text-amber-900';
    let badge = 'UNCERTAIN';
    let heading = res.message || 'We could not confidently verify this image. Please upload a clearer photograph or request manual review.';
    if (res.status === 'VALID') {
      style = 'bg-emerald-50 border-emerald-300 text-emerald-900';
      badge = 'VALID EVIDENCE';
    } else if (res.status === 'INVALID') {
      style = 'bg-red-50 border-red-300 text-red-900';
      badge = 'INVALID EVIDENCE';
    }
    const confPct = typeof res.confidence === 'number' ? `${Math.round(res.confidence * 100)}%` : '—';
    box.innerHTML = `
      <div class="rounded-xl border p-3 text-xs space-y-1.5 ${style}" role="status" aria-live="polite">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <strong class="uppercase tracking-wide">${esc(badge)}</strong>
          <span class="font-semibold">Confidence: ${esc(confPct)}${res.cached ? ' · cached' : ''}</span>
        </div>
        <p class="font-semibold text-sm">${esc(heading)}</p>
        ${res.detected_content ? `<p><b>Detected:</b> ${esc(res.detected_content)}</p>` : ''}
        ${res.reason ? `<p><b>Reason:</b> ${esc(res.reason)}</p>` : ''}
        ${res.requires_manual_review ? '<p class="font-semibold">Manual review path: You may still submit for officer verification if you believe this photo is genuine.</p>' : ''}
        <div class="flex flex-wrap gap-2 pt-1">
          ${res.status === 'INVALID' ? `<button type="button" data-img-replace="${photoIdx}" class="px-3 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold">Replace Photo</button>` : ''}
          <button type="button" data-img-retry="${photoIdx}" class="px-3 py-1 rounded-lg border border-current/30 bg-white/80 font-bold">Retry Verification</button>
        </div>
      </div>`;

    box.querySelector('[data-img-replace]')?.addEventListener('click', () => {
      if (typeof S !== 'undefined' && Array.isArray(S.photos) && S.photos[photoIdx]) {
        S.photos.splice(photoIdx, 1);
        if (typeof renderPhotos === 'function') renderPhotos();
      }
      box.innerHTML = '';
      const gal = document.getElementById('gal-in') || document.getElementById('in-proof');
      if (gal) gal.click();
    });
    box.querySelector('[data-img-retry]')?.addEventListener('click', () => verifyPhotoAtIndex(photoIdx, true));
  }

  async function verifyPhotoAtIndex(idx, force = false) {
    const s = getSession();
    if (!s || !s.token || typeof S === 'undefined' || !Array.isArray(S.photos) || !S.photos[idx]) return;
    const p = S.photos[idx];
    const ctx = currentContext();
    const key = `${p.hash || p.url.slice(-32)}|${ctx.category}|${ctx.description.slice(0, 60)}`;
    if (!force && verifiedHashes.has(key)) {
      renderResultCard(verifiedHashes.get(key), idx);
      return;
    }

    const box = ensureBox();
    if (box) {
      box.innerHTML = '<div class="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-900">Verifying uploaded image relevance with AI…</div>';
    }
    try {
      const r = await fetch('/api/evidence/verify-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.token },
        body: JSON.stringify({
          image: p.url,
          category: ctx.category,
          description: ctx.description,
          mode: 'citizen_evidence'
        })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) throw new Error(d.error || `HTTP ${r.status}`);
      verifiedHashes.set(key, d);
      renderResultCard(d, idx);
    } catch (err) {
      renderResultCard({
        status: 'UNCERTAIN',
        confidence: 0,
        detected_content: 'unavailable',
        reason: err.message,
        requires_manual_review: true,
        message: 'We could not confidently verify this image. Please upload a clearer photograph or request manual review.'
      }, idx);
    }
  }

  function init() {
    document.addEventListener('change', (e) => {
      if (!['in-proof', 'cam-in', 'gal-in'].includes(e.target?.id)) return;
      setTimeout(() => {
        if (typeof S !== 'undefined' && Array.isArray(S.photos) && S.photos.length > 0) {
          verifyPhotoAtIndex(S.photos.length - 1, false);
        }
      }, 450);
    });
  }

  window.CivicSetuImageVerify = { verifyPhotoAtIndex };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
