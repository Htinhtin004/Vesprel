// Tiny view helpers: auto-escaping HTML templates, toasts and bottom sheets.
const RAW = Symbol('raw');

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export const raw = (s) => ({ [RAW]: true, s: String(s ?? '') });
const fmt = (v) => {
  if (v === null || v === undefined || v === false) return '';
  if (Array.isArray(v)) return v.map(fmt).join('');
  if (typeof v === 'object' && v[RAW]) return v.s;
  return esc(v);
};
/** Tagged template: interpolations are escaped unless wrapped in raw() or produced by html``. */
export function html(strings, ...vals) {
  let out = '';
  strings.forEach((str, i) => { out += str; if (i < vals.length) out += fmt(vals[i]); });
  return raw(out);
}
export function render(el, tpl) { el.innerHTML = tpl[RAW] ? tpl.s : esc(tpl); }

export const LOGO = raw('<svg viewBox="0 0 512 512" aria-hidden="true"><rect width="512" height="512" rx="112" fill="var(--raise)"/><circle cx="256" cy="256" r="150" fill="var(--heat)"/><circle cx="318" cy="214" r="138" fill="var(--raise)"/></svg>');

/** Delegated click handling: <button data-act="name" data-x="..."> */
export function onAct(root, handlers) {
  const fn = async (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || !root.contains(el)) return;
    const h = handlers[el.dataset.act];
    if (!h) return;
    e.preventDefault();
    try { await h(el, e); } catch (err) { toast(err.message || String(err), 'error'); console.error(err); }
  };
  root.addEventListener('click', fn);
  return () => root.removeEventListener('click', fn);
}

let toastTimer = null;
/** Hides the current toast, e.g. an old error once the user tries again. */
export function clearToast() {
  clearTimeout(toastTimer);
  const el = document.getElementById('toast');
  if (el) el.className = 'toast';
}
export function toast(message, kind = 'info') {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); document.body.append(el); }
  el.className = `toast show ${kind}`;
  el.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, kind === 'error' ? 6000 : 3200);
}

/** Modal bottom sheet. Resolves with whatever an [data-resolve] button carries, or null when dismissed. */
export function sheet(tpl, { onMount } = {}) {
  return new Promise((resolve) => {
    const prev = document.activeElement;
    const wrap = document.createElement('div');
    wrap.className = 'sheet-wrap';
    wrap.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${tpl.s}</div>`;
    document.body.append(wrap);
    requestAnimationFrame(() => wrap.classList.add('open'));
    const close = (value) => {
      wrap.classList.remove('open');
      document.removeEventListener('keydown', key);
      setTimeout(() => wrap.remove(), 200);
      prev?.focus?.();
      resolve(value);
    };
    const key = (e) => { if (e.key === 'Escape') close(null); };
    document.addEventListener('keydown', key);
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap) return close(null);
      const b = e.target.closest('[data-resolve]');
      if (b) close(b.dataset.resolve === '' ? true : b.dataset.resolve);
    });
    onMount?.(wrap.querySelector('.sheet'), close);
    (wrap.querySelector('[autofocus]') ?? wrap.querySelector('button, input, select'))?.focus();
  });
}

/** 0–10 pain picker. Returns the chosen number or null. */
export function askPain(title, sub = '') {
  const faces = ['No pain', '', '', 'Mild', '', 'Moderate', '', 'Severe', '', '', 'Worst'];
  return sheet(html`<h2>${title}</h2>${sub ? html`<p class="muted small" style="margin-top:.4rem">${sub}</p>` : ''}
    <div class="painpick" role="group" aria-label="Pain from 0 to 10">
      ${Array.from({ length: 11 }, (_, i) => html`<button class="pp" data-resolve="${i}" style="--i:${i}" aria-label="${i} out of 10${faces[i] ? ', ' + faces[i] : ''}">${i}</button>`)}
    </div>
    <div class="painpick-legend tiny muted"><span>0 none</span><span>5 moderate</span><span>10 worst</span></div>
    <button class="btn ghost small" data-resolve="cancel" style="margin-top:.8rem">Cancel</button>`).then((v) => (v === null || v === 'cancel' ? null : Number(v)));
}

export function confirmSheet(title, text, { ok = 'OK', danger = false } = {}) {
  return sheet(html`<h2>${title}</h2><p class="muted" style="margin:.6rem 0 1.2rem">${text}</p>
    <div class="row-btns"><button class="btn ${danger ? 'danger' : 'primary'}" data-resolve="yes">${ok}</button><button class="btn ghost" data-resolve="no">Cancel</button></div>`).then((v) => v === 'yes');
}

export const pct = (p) => `${Math.round(p * 100)} %`;
export function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}
/** localStorage that never throws (private mode, blocked storage, sandboxed frames). */
export const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};
/** True in the static/shareable build, where downloads and pop-ups are not available. */
export const isStatic = () => !!document.querySelector('meta[name="vesprel-static"]');

export function download(name, text, type) {
  if (isStatic()) { toast('Downloads are switched off in this shareable demo. They work in the installed app.'); return false; }
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
}
