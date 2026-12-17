// Sends account emails (password reset). Uses Resend's HTTP API when RESEND_API_KEY and
// MAIL_FROM are set (https://resend.com, free tier: 3,000 emails a month). Without them, the
// email is printed to the server log during development and dropped in production, so a
// misconfigured server never fails a request or reveals whether an account exists.

export function mailConfigured() {
  return !!(process.env.RESEND_API_KEY && process.env.MAIL_FROM);
}

export async function sendMail({ to, subject, text }) {
  if (!mailConfigured()) {
    if (process.env.NODE_ENV === 'production') console.warn('[mail] RESEND_API_KEY / MAIL_FROM not set: a password-reset email was not sent');
    else console.log(`[mail] (development, not sent) to ${to}: ${subject}\n${text}`);
    return { sent: false };
  }
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 10000);
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.MAIL_FROM, to: [to], subject, text }),
      signal: ctl.signal,
    });
    if (!r.ok) console.error(`[mail] Resend answered ${r.status}`);
    return { sent: r.ok };
  } catch (e) {
    console.error(`[mail] sending failed: ${e.message}`);
    return { sent: false };
  } finally { clearTimeout(t); }
}

export function resetEmail(link) {
  return {
    subject: 'Reset your Vesprel password',
    text: [
      'Someone asked to reset the password for your Vesprel account.',
      '',
      `Choose a new password here (the link works once, for 30 minutes):`,
      link,
      '',
      'If this was not you, ignore this email. Your password stays the same.',
      '',
      'Vesprel',
    ].join('\n'),
  };
}
