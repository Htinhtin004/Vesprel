import { html, render, onAct, toast, sheet } from '../ui.js';

/** Full-screen report viewer (shadow DOM keeps the report's styles apart from the app). */
function showReport(reportHtml) {
  const wrap = document.createElement('div');
  wrap.className = 'report-view';
  wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true'); wrap.setAttribute('aria-label', 'Doctor report');
  const bar = document.createElement('div'); bar.className = 'report-bar';
  const close = document.createElement('button'); close.className = 'btn small'; close.textContent = 'Close report';
  bar.append(close); wrap.append(bar);
  const host = document.createElement('div'); host.className = 'report-host'; wrap.append(host);
  const shadow = host.attachShadow({ mode: 'open' });
  const doc = new DOMParser().parseFromString(reportHtml, 'text/html');
  shadow.innerHTML = [...doc.head.querySelectorAll('style')].map((st) => st.outerHTML).join('') + '<style>:host{all:initial;display:block}main{background:#fff;color:#1d1424}#print{display:none}</style>' + doc.body.innerHTML.replace(/<script[\s\S]*?<\/script>/g, '');
  const done = () => { wrap.remove(); document.removeEventListener('keydown', key); };
  const key = (e) => { if (e.key === 'Escape') done(); };
  close.addEventListener('click', done); document.addEventListener('keydown', key);
  document.body.append(wrap); close.focus();
}

const LEVEL = {
  urgent: { cls: 'alert', label: 'Get care today' },
  doctor: { cls: 'warn', label: 'See a doctor' },
  mention: { cls: 'info', label: 'Mention it' },
  ok: { cls: 'ok', label: 'No warning signs' },
};

export async function mount(root, ctx) {
  const today = ctx.today();
  let care = await ctx.api.care(today);
  let answers = { ...care.result.answers };
  let editing = !care.answeredAt;

  const draw = () => {
    const r = care.result;
    const lv = LEVEL[r.level];
    render(root, html`
      <section class="hello"><div><p class="eyebrow">Care</p><h1>Warning-sign check</h1></div></section>

      <section class="card status ${lv.cls}">
        <div class="card-head"><h3>${r.headline}</h3><span class="pill ${lv.cls}">${lv.label}</span></div>
        ${r.items.length ? html`<ul class="flags">${r.items.map((i) => html`<li class="${i.level}"><b>${i.title}</b><span class="small muted">${i.detail}</span><span class="tiny muted">${i.from === 'logs' ? 'Found in your logs' : 'From your answers'} · ${i.source}</span></li>`)}</ul>` : html`<p class="muted small">Nothing in your answers or logs needs attention. Vesprel checks your logs again every time you open this page.</p>`}
        ${r.endometriosis ? html`<div class="banner info"><b>About endometriosis.</b> Some of your answers match symptoms that NICE guidance says should make a doctor consider endometriosis. It affects about 1 in 10 women of reproductive age and diagnosis often takes years, so bring the report below to your appointment. Vesprel cannot diagnose it.</div>` : ''}
        <p class="tiny muted" style="margin-top:.6rem">${care.answeredAt ? `Answers saved ${care.answeredAt}. ` : ''}This is a screening aid, not a diagnosis. If you feel very unwell, call your local emergency number.</p>
      </section>

      <section class="card">
        <div class="card-head"><h3>Your answers</h3>${editing ? '' : html`<button class="btn small" data-act="edit">Update</button>`}</div>
        ${editing ? html`<p class="muted small" style="margin:.3rem 0 .8rem">Tick anything that has happened in the last 6 months.</p>
          <form class="qs" data-q>${care.questions.map((q) => html`<label class="q ${q.level}"><input type="checkbox" name="${q.id}" ${answers[q.id] ? 'checked' : ''}><span>${q.text}</span></label>`)}</form>
          <div class="row-btns"><button class="btn primary" data-act="save">Check my answers</button>${care.answeredAt ? html`<button class="btn ghost" data-act="cancel">Cancel</button>` : ''}</div>`
        : html`<p class="small muted">${Object.values(answers).filter(Boolean).length} of ${care.questions.length} signs ticked.</p>`}
      </section>

      <section class="card">
        <h3>Doctor report</h3>
        <p class="muted small" style="margin:.3rem 0 .8rem">One page with your cycle lengths, pain pattern, what you have tried and the warning signs above. Print it, save it as PDF, or share a read-only link that expires in 14 days.</p>
        <div class="row-btns"><button class="btn primary" data-act="open">Open report</button>
        ${ctx.api.mode === 'server' ? html`<button class="btn" data-act="share">Create share link</button><button class="btn ghost" data-act="revoke">Withdraw links</button>` : ''}</div>
        <p class="tiny muted" id="sharebox" style="margin-top:.6rem"></p>
      </section>
    `);
  };
  draw();

  return onAct(root, {
    async edit() { editing = true; draw(); },
    async cancel() { editing = false; answers = { ...care.result.answers }; draw(); },
    async save() {
      const form = root.querySelector('[data-q]');
      answers = Object.fromEntries(care.questions.map((q) => [q.id, form.elements[q.id].checked]));
      care = await ctx.api.saveCare(answers, today);
      editing = false; draw();
      if (care.result.level === 'urgent') await sheet(html`<h2>Please get medical care today</h2><p style="margin:.6rem 0 1rem">One or more of your answers can be a sign of something that needs prompt attention. Contact your doctor, an urgent care service or your local emergency number.</p><button class="btn primary" data-resolve="ok">I understand</button>`);
      else toast('Answers saved');
    },
    async open() {
      if (ctx.api.mode !== 'server') { showReport(await ctx.api.reportHtml(today)); return; }
      const w = window.open('', '_blank');
      const { url } = await ctx.api.openReport(today);
      if (w) w.location.href = url; else location.href = url;
    },
    async share() {
      const r = await ctx.api.shareReport(today);
      const box = root.querySelector('#sharebox');
      box.innerHTML = '';
      const a = document.createElement('a'); a.href = r.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = r.url;
      box.append('Link (valid until ', new Date(r.expiresAt).toLocaleDateString(), '): ', a);
      try { await navigator.clipboard.writeText(r.url); toast('Link copied'); } catch { toast('Link created'); }
    },
    async revoke() { await ctx.api.revokeShares(); toast('All share links withdrawn'); root.querySelector('#sharebox').textContent = ''; },
  });
}
