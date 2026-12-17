import { html, render, onAct, toast, clearToast, LOGO } from '../ui.js';
import { addDays, compareISO } from '../../shared/dates.js';
import { HEALTH_QUESTIONS } from '../../shared/safety-gate.js';
import { POPULATION } from '../../shared/population-data.js';

const MIN_PW = 10;
const pwField = (id, label, autocomplete) => html`<div class="field"><label class="label" for="${id}">${label}</label>
  <div class="pw"><input id="${id}" type="password" autocomplete="${autocomplete}" maxlength="128" required>
  <button type="button" class="btn ghost small" data-act="peek" data-for="${id}" aria-label="Show password" aria-pressed="false">Show</button></div></div>`;

/**
 * Shown when nobody is signed in. Paths: sign in, create an account (then two set-up steps),
 * try the demo, or use Vesprel without an account on this device. Also handles password-reset
 * links (#/reset/<token>) and "forgot password".
 */
export async function mount(root, ctx) {
  const resetToken = (location.hash.match(/^#\/reset\/([\w-]{40,60})$/) ?? [])[1] ?? null;
  const server = ctx.api.accounts;
  let step = resetToken ? 'reset' : 'start';
  let busy = false;
  const data = { name: '', email: '', start: addDays(ctx.today(), -14), length: 5, health: {}, withAccount: false };
  const val = (id) => root.querySelector(`#${id}`)?.value ?? '';

  const draw = () => {
    if (step === 'start') {
      render(root, html`<section class="welcome">
        <div class="welcome-logo">${LOGO}</div>
        <p class="eyebrow">Vesprel</p>
        <h1>Relief that arrives <em>before</em> the cramp does.</h1>
        <p class="muted">Vesprel forecasts period pain days ahead, tells you the evening before, runs the Vesprel Patch, and learns which drug-free programme works for you.</p>
        <div class="welcome-btns">
          ${server ? html`<button class="btn primary big" data-act="toSignup">Create an account</button>
          <button class="btn big" data-act="toSignin">Sign in</button>` : ''}
          <button class="btn ${server ? 'ghost' : 'primary'} big" data-act="demo">Explore with demo data</button>
          <button class="btn ${server ? 'ghost' : ''} big" data-act="own">${server ? 'Try without an account' : 'Start with my own cycle'}</button>
        </div>
        <p class="tiny muted">The forecast starts from ${POPULATION.counts.cycles.toLocaleString('en')} real cycles and learns from yours. ${server ? 'Data is encrypted on the Vesprel server.' : 'Offline mode: everything stays in this browser.'}</p>
      </section>`);
    } else if (step === 'signup') {
      render(root, html`<section class="welcome narrow"><p class="eyebrow">Create your account</p><h2>Keep your cycle safe on every device</h2>
        <form class="authform" novalidate>
          <div class="field"><label class="label" for="name">What should we call you? (optional)</label><input id="name" maxlength="40" autocomplete="given-name" value="${data.name}"></div>
          <div class="field"><label class="label" for="email">Email</label><input id="email" type="email" autocomplete="email" inputmode="email" maxlength="254" required value="${data.email}"></div>
          ${pwField('password', `Password (at least ${MIN_PW} characters)`, 'new-password')}
          <p class="tiny muted">A short sentence works well, for example three words and a number.</p>
          <div class="row-btns"><button type="submit" class="btn primary" data-act="signup">Create account</button><button type="button" class="btn ghost" data-act="home">Back</button></div>
        </form>
        <p class="small muted">Already have an account? <button class="linkbtn" data-act="toSignin">Sign in</button></p></section>`);
    } else if (step === 'signin') {
      render(root, html`<section class="welcome narrow"><p class="eyebrow">Welcome back</p><h2>Sign in</h2>
        <form class="authform" novalidate>
          <div class="field"><label class="label" for="email">Email</label><input id="email" type="email" autocomplete="username" inputmode="email" maxlength="254" required value="${data.email}"></div>
          ${pwField('password', 'Password', 'current-password')}
          <div class="row-btns"><button type="submit" class="btn primary" data-act="signin">Sign in</button><button type="button" class="btn ghost" data-act="home">Back</button></div>
        </form>
        <p class="small muted"><button class="linkbtn" data-act="toForgot">Forgot your password?</button> · New here? <button class="linkbtn" data-act="toSignup">Create an account</button></p></section>`);
    } else if (step === 'forgot') {
      render(root, html`<section class="welcome narrow"><p class="eyebrow">Password help</p><h2>Reset your password</h2>
        <p class="muted small">Enter your account’s email. We will send a link that works once, for 30 minutes.</p>
        <form class="authform" novalidate>
          <div class="field"><label class="label" for="email">Email</label><input id="email" type="email" autocomplete="email" inputmode="email" maxlength="254" required value="${data.email}"></div>
          <div class="row-btns"><button type="submit" class="btn primary" data-act="forgot">Send reset link</button><button type="button" class="btn ghost" data-act="toSignin">Back</button></div>
        </form></section>`);
    } else if (step === 'sent') {
      render(root, html`<section class="welcome narrow"><p class="eyebrow">Check your inbox</p><h2>Reset link sent</h2>
        <p class="muted">If ${data.email} has a Vesprel account, an email with a reset link is on its way. It can take a minute; check your spam folder too.</p>
        <div class="row-btns"><button class="btn" data-act="toSignin">Back to sign in</button></div></section>`);
    } else if (step === 'reset') {
      render(root, html`<section class="welcome narrow"><p class="eyebrow">Password help</p><h2>Choose a new password</h2>
        <form class="authform" novalidate>
          ${pwField('password', `New password (at least ${MIN_PW} characters)`, 'new-password')}
          <p class="tiny muted">After this, Vesprel signs you out on every other device.</p>
          <div class="row-btns"><button type="submit" class="btn primary" data-act="reset">Save and sign in</button><button type="button" class="btn ghost" data-act="home">Cancel</button></div>
        </form></section>`);
    } else if (step === 'period') {
      render(root, html`<section class="welcome narrow"><p class="eyebrow">Step 1 of 2</p><h2>Your last period</h2>
        ${data.withAccount ? '' : html`<div class="field"><label class="label" for="name">What should we call you? (optional)</label><input id="name" maxlength="40" value="${data.name}"></div>`}
        <div class="field"><label class="label" for="start">When did your last period start?</label><input id="start" type="date" max="${ctx.today()}" value="${data.start}"></div>
        <div class="field"><label class="label" for="len">How many days did it last?</label><input id="len" type="number" min="1" max="14" value="${data.length}"></div>
        <p class="tiny muted">Add earlier periods later in the Cycle tab. Each one makes the forecast more personal.</p>
        <div class="row-btns"><button class="btn primary" data-act="next">Next</button>${data.withAccount ? '' : html`<button class="btn ghost" data-act="home">Back</button>`}</div></section>`);
    } else {
      render(root, html`<section class="welcome narrow"><p class="eyebrow">Step 2 of 2</p><h2>Safety questions</h2>
        <p class="muted small">Vesprel’s safety gate uses these before every session. Tick any that apply.</p>
        <form class="qs" data-h>${HEALTH_QUESTIONS.filter((q) => q.id !== 'skinIrritation').map((q) => html`<label class="q"><input type="checkbox" name="${q.id}" ${data.health[q.id] ? 'checked' : ''}><span>${q.label}</span></label>`)}</form>
        <div class="row-btns"><button class="btn primary" data-act="finish">Finish</button><button class="btn ghost" data-act="back">Back</button></div></section>`);
    }
    const form = root.querySelector('form.authform');
    if (form) [...form.querySelectorAll('input')].find((i) => !i.value)?.focus();
  };

  /** Runs one form action at a time; errors appear as a toast and the form stays filled in. */
  const submit = async (fn) => {
    if (busy) return;
    busy = true;
    clearToast();
    const buttons = [...root.querySelectorAll('button[type=submit]')];
    buttons.forEach((b) => { b.disabled = true; b.setAttribute('aria-busy', 'true'); });
    try { await fn(); } catch (e) { toast(e.message, 'error'); } finally {
      busy = false;
      buttons.forEach((b) => { b.disabled = false; b.removeAttribute('aria-busy'); });
    }
  };

  draw();
  return onAct(root, {
    async peek(el) {
      const input = root.querySelector(`#${el.dataset.for}`);
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      el.textContent = show ? 'Hide' : 'Show';
      el.setAttribute('aria-pressed', String(show));
      el.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    },
    async home() { if (resetToken) history.replaceState(null, '', location.pathname); step = 'start'; draw(); },
    async toSignup() { data.email = val('email') || data.email; step = 'signup'; draw(); },
    async toSignin() { data.email = val('email') || data.email; step = 'signin'; draw(); },
    async toForgot() { data.email = val('email') || data.email; step = 'forgot'; draw(); },
    async demo() { await ctx.api.demoLogin(ctx.today()); ctx.signedIn(); },
    async own() { data.withAccount = false; step = 'period'; draw(); },
    async signup() {
      await submit(async () => {
        data.name = val('name').trim(); data.email = val('email').trim();
        const pw = val('password');
        if (!data.email.includes('@')) throw new Error('Please enter a valid email address');
        if ([...pw].length < MIN_PW) throw new Error(`Use at least ${MIN_PW} characters for your password`);
        await ctx.api.register(data.email, pw, data.name);
        data.withAccount = true; step = 'period'; draw();
      });
    },
    async signin() {
      await submit(async () => {
        data.email = val('email').trim();
        await ctx.api.login(data.email, val('password'));
        ctx.signedIn();
      });
    },
    async forgot() {
      await submit(async () => {
        data.email = val('email').trim();
        if (!data.email.includes('@')) throw new Error('Please enter a valid email address');
        await ctx.api.forgotPassword(data.email);
        step = 'sent'; draw();
      });
    },
    async reset() {
      await submit(async () => {
        const pw = val('password');
        if ([...pw].length < MIN_PW) throw new Error(`Use at least ${MIN_PW} characters for your password`);
        await ctx.api.resetPassword(resetToken, pw);
        toast('Password changed. You are signed in.');
        ctx.signedIn();
      });
    },
    async back() { step = 'period'; draw(); },
    async next() {
      if (!data.withAccount) data.name = val('name').trim();
      data.start = val('start');
      data.length = Math.max(1, Math.min(14, Number(val('len')) || 5));
      if (!data.start || compareISO(data.start, ctx.today()) > 0) { toast('Pick a start date up to today', 'error'); return; }
      step = 'safety'; draw();
    },
    async finish() {
      const f = root.querySelector('[data-h]');
      for (const q of HEALTH_QUESTIONS) if (f.elements[q.id]) data.health[q.id] = f.elements[q.id].checked;
      const today = ctx.today();
      if (!data.withAccount) await ctx.api.createAccount(data.name);
      const end = addDays(data.start, data.length - 1);
      await ctx.api.addPeriod({ start: data.start, end: compareISO(end, today) <= 0 ? end : null }, today);
      await ctx.api.updateProfile({ health: data.health, onboarded: true, name: data.name });
      ctx.signedIn();
    },
  });
}
