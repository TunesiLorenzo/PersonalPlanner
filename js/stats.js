// Derived numbers for the Progress tab, the Log and the Today streaks.
import { getDoc, list, get } from './store.js';
import { logicalToday, addDays } from './dates.js';
import { today, habits, habitStatus, scheduledOn, dayInfo, catOf, routineFor, SLOTS, targetOf, habitEntry } from './model.js';

// Cell helpers for routine items: how full a partial day was, and an "n/target" label.
export function fracOn(h, d) {
  const t = targetOf(h);
  if (t <= 1) return 0.5;
  return Math.min(1, (habitEntry(d, h.id)?.count || 0) / t);
}
export function cellExtra(h, d) {
  if (h.countable) { const c = countOn(h, d); return c ? `${c} ${h.unit || ''}` : ''; }
  if (targetOf(h) > 1) { const e = habitEntry(d, h.id); return e?.count != null ? `${e.count} of ${targetOf(h)}` : ''; }
  return '';
}

export const logicalDateOf = (ts) => logicalToday(getDoc().settings.dayStartsAt, new Date(ts));

// The n dates ending at `end` (oldest first).
export const lastNDates = (n, end = today()) => Array.from({ length: n }, (_, i) => addDays(end, i - n + 1));

// Map date -> tasks completed that (logical) day.
export function doneByDate() {
  const map = new Map();
  for (const t of list('tasks')) {
    if (!t.done || !t.doneAt) continue;
    const d = logicalDateOf(t.doneAt);
    if (!map.has(d)) map.set(d, []);
    map.get(d).push(t);
  }
  for (const ts of map.values()) ts.sort((a, b) => a.doneAt - b.doneAt);
  return map;
}

// 'off' (not scheduled) | 'full' | 'min' | 'miss' | 'clean' | 'slip' | null (no entry) | 'future'
export function dayStatus(h, date, ref = today()) {
  if (date > ref) return 'future';
  if (h.kind !== 'avoid' && !scheduledOn(h, date, dayInfo(date).type)) return 'off';
  return habitStatus(date, h);
}

export const isGood = (h, s) => (h.kind === 'avoid' ? s === 'clean' : s === 'full' || s === 'min');

function historyStart(h, ref) {
  let start = ref;
  for (const e of list('habitLog')) if (e.habit === h.id && e.date < start) start = e.date;
  if (h.builtin === 'top3') for (const d of list('days')) if (d.top3?.length && d.id < start) start = d.id;
  const floor = addDays(ref, -400);
  return start < floor ? floor : start;
}

// Current streak counts back from today; today not logged yet doesn't break it.
export function streaks(h, ref = today()) {
  let best = 0, run = 0;
  for (let d = historyStart(h, ref); d <= ref; d = addDays(d, 1)) {
    const s = dayStatus(h, d, ref);
    if (s === 'off' || s === 'partial') continue; // partial holds a streak: no break, no extra day
    if (isGood(h, s)) { run++; if (run > best) best = run; }
    else if (!(d === ref && s == null)) run = 0;
  }
  return { current: run, best };
}

// Share of scheduled days in `dates` that were good (today counts only once logged).
export function rate(h, dates, ref = today()) {
  let good = 0, total = 0;
  for (const d of dates) {
    const s = dayStatus(h, d, ref);
    if (s === 'off' || s === 'future' || (d === ref && s == null)) continue;
    total++;
    if (isGood(h, s)) good++;
    else if (s === 'partial') good += 0.5;
  }
  return { good, total, pct: total ? Math.round((good / total) * 100) : null };
}

export function daysSinceSlip(h, ref = today()) {
  let last = null;
  for (const e of list('habitLog')) if (e.habit === h.id && e.status === 'slip' && e.date <= ref && (!last || e.date > last)) last = e.date;
  if (!last) return null;
  let n = 0;
  for (let d = last; d < ref; d = addDays(d, 1)) n++;
  return n;
}

export const countOn = (h, date) => list('habitLog').find((e) => e.habit === h.id && e.date === date)?.count || 0;

// Top-3 outcome per day: 'full' | 'min' | 'miss' | null (no top 3 set / today pending).
export function top3Outcome(date, ref = today()) {
  const info = dayInfo(date);
  if (!info.top3.length) return null;
  const h = habits().find((x) => x.builtin === 'top3') || { builtin: 'top3', id: 'top3' };
  const s = habitStatus(date, h);
  return date === ref && s == null ? null : s;
}

// Tasks done per category over `dates`, sorted descending.
export function doneByCategory(dates, done = doneByDate()) {
  const counts = new Map();
  for (const d of dates) for (const t of done.get(d) || []) {
    const { cat } = catOf(t);
    const key = cat ? cat.id : '_none';
    const row = counts.get(key) || { id: key, name: cat ? cat.name : 'No category', color: cat ? cat.color : null, n: 0 };
    row.n++;
    counts.set(key, row);
  }
  return [...counts.values()].sort((a, b) => b.n - a.n);
}

// Never miss twice: build habits missed yesterday and not yet done today.
export function missedYesterday(ref = today()) {
  const y = addDays(ref, -1);
  const type = dayInfo(ref).type;
  return habits().filter((h) => h.kind !== 'avoid' && h.showOnToday !== false
    && dayStatus(h, y, ref) === 'miss' && scheduledOn(h, ref, type) && !isGood(h, habitStatus(ref, h)));
}

// Today's progress ring: routine items + top-3 tasks.
export function dayProgress(date = today()) {
  const info = dayInfo(date);
  const items = SLOTS.flatMap(([slot]) => routineFor(date, slot, info.type));
  const top = info.top3.map((id) => get('tasks', id)).filter(Boolean);
  const done = items.filter((h) => isGood(h, habitStatus(date, h))).length + top.filter((t) => t.done).length;
  return { done, total: items.length + top.length };
}
