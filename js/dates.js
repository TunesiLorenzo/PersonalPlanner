// Date helpers. All dates are local "YYYY-MM-DD" strings.

export const pad = (n) => String(n).padStart(2, '0');
export const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

export const toMin = (hhmm) => { if (!hhmm) return null; const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
export const fromMin = (min) => `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;

// The "logical" day starts at dayStartsAt (default 04:00): at 01:30 it is still yesterday.
export function logicalToday(dayStartsAt = '04:00', now = new Date()) {
  return fmt(new Date(now.getTime() - toMin(dayStartsAt) * 60000));
}

// Minutes since midnight of the logical day (01:30 after midnight => 25*60+30).
export function logicalNowMin(dayStartsAt = '04:00', now = new Date()) {
  const m = now.getHours() * 60 + now.getMinutes();
  return m < toMin(dayStartsAt) ? m + 1440 : m;
}

export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return fmt(d); };
export const weekday = (s) => parse(s).getDay(); // 0 = Sunday
export const DAY_ABBR = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const dayAbbr = (s) => DAY_ABBR[weekday(s)];

export const weekStart = (s) => addDays(s, -((weekday(s) + 6) % 7)); // Monday
export const weekDates = (s) => { const m = weekStart(s); return [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(m, i)); };

export function isoWeekId(s) {
  const d = parse(s);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7)); // Thursday of this week
  const year = d.getFullYear();
  const jan4 = new Date(year, 0, 4);
  const week = 1 + Math.round(((d - jan4) / 86400000 - 3 + ((jan4.getDay() + 6) % 7)) / 7);
  return `${year}-W${pad(week)}`;
}

export const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);

export const prettyDate = (s) => parse(s).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
export const shortDate = (s) => parse(s).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

export function duration(min) {
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h}h${m ? ' ' + m + 'm' : ''}` : `${m}m`;
}
