// Calendar-date helpers. Every date in Vesprel is an ISO "YYYY-MM-DD" string
// interpreted as a whole calendar day, so arithmetic is done in UTC and never
// shifts across time zones or daylight-saving changes.

export const DAY_MS = 86400000;
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function isISODate(s) {
  if (typeof s !== 'string') return false;
  const m = ISO_RE.exec(s);
  if (!m) return false;
  const y = +m[1], mo = +m[2], d = +m[3];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function toMs(s) {
  if (!isISODate(s)) throw new RangeError(`Not a valid date: ${String(s)}`);
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function fromMs(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(s, n) {
  return fromMs(toMs(s) + Math.round(n) * DAY_MS);
}

/** Whole days from b to a (a - b). */
export function diffDays(a, b) {
  return Math.round((toMs(a) - toMs(b)) / DAY_MS);
}

/** Today's date in the viewer's local time zone. */
export function localToday(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function fmtShort(s) {
  const dt = new Date(toMs(s));
  return `${MONTHS[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
}

export function fmtWeekday(s) {
  return WEEKDAYS[new Date(toMs(s)).getUTCDay()];
}

export function fmtRange(a, b) {
  if (a === b) return fmtShort(a);
  const da = new Date(toMs(a)), db = new Date(toMs(b));
  if (da.getUTCMonth() === db.getUTCMonth()) return `${fmtShort(a)}–${db.getUTCDate()}`;
  return `${fmtShort(a)} – ${fmtShort(b)}`;
}

export function compareISO(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}
