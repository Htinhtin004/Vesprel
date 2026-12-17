// Calendar export (RFC 5545): put likely cramp days into Google, Apple or
// Outlook calendars so exams, shifts and travel can be planned around them.
import { addDays } from './dates.js';

const fold = (line) => {
  const out = [];
  let s = line;
  while (s.length > 74) { out.push(s.slice(0, 74)); s = ' ' + s.slice(74); }
  out.push(s);
  return out.join('\r\n');
};
const esc = (t) => String(t).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
const compact = (iso) => iso.replace(/-/g, '');

/** days: painForecast() output; window: [start, end] of the period window */
export function buildICS({ days, window, stamp = new Date().toISOString() }) {
  const dtstamp = stamp.replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Vesprel//Pain Forecast//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Vesprel forecast'];
  const event = (uid, date, endExclusive, summary, desc) => {
    lines.push('BEGIN:VEVENT', `UID:${uid}@vesprel.app`, `DTSTAMP:${dtstamp}`, `DTSTART;VALUE=DATE:${compact(date)}`, `DTEND;VALUE=DATE:${compact(endExclusive)}`,
      fold(`SUMMARY:${esc(summary)}`), fold(`DESCRIPTION:${esc(desc)}`), 'TRANSP:TRANSPARENT', 'END:VEVENT');
  };
  if (window?.[0] && window?.[1]) {
    event(`window-${window[0]}`, window[0], addDays(window[1], 1), 'Vesprel: period window', 'Your next period is most likely to start in this window (80 % range).');
  }
  for (const d of days) {
    if (d.pCramp < 0.35) continue;
    const pct = Math.round(d.pCramp * 100);
    event(`cramp-${d.date}`, d.date, addDays(d.date, 1), `Vesprel: cramps ${pct >= 60 ? 'likely' : 'possible'} (${pct} %)`,
      `Forecast pain about ${d.expected.toFixed(1)}/10 on average. Charge your patch the evening before.`);
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
