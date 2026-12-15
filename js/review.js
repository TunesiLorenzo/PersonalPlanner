// Weekly review: look back at last week, clear the inbox, plan the days, set priorities.
//
// weeks["YYYY-Www"] = { priorities: [{ id, text, taskId?, done }], good, hard, reviewedAt }
// (older data may also carry uniDays: ["Tue", …], still honoured by dayType()).
import { get, put, uid, getDoc } from './store.js';
import { addDays, weekStart, weekday, isoWeekId, daysBetween } from './dates.js';
import { today, habits, avoidHabits } from './model.js';
import { doneByDate, doneByCategory, rate, dayStatus, top3Outcome, streaks } from './stats.js';
import { doneOnDate } from './recurring.js';

export const REVIEW_DAYS = ['Fri', 'Sat', 'Sun', 'Mon'];
const OFFSET = { Fri: 3, Sat: 2, Sun: 1, Mon: 0 }; // days before the planned week's Monday

// The week being planned: from Friday on, that's next week; Mon–Thu it's the current one.
export function reviewTarget(date = today()) {
  const wd = weekday(date); // 0 = Sun
  return wd === 0 || wd >= 5 ? addDays(weekStart(date), 7) : weekStart(date);
}
export const weekIdOf = (monday) => isoWeekId(monday);
export const weekRec = (monday) => get('weeks', weekIdOf(monday)) || {};
export const putWeek = (monday, patch) => put('weeks', weekIdOf(monday), patch);

// Due: from the review day before the planned week until its Wednesday, unless done.
export function reviewDue(date = today()) {
  const mon = reviewTarget(date);
  if (weekRec(mon).reviewedAt) return false;
  const day = getDoc().settings.reviewDay || 'Sun';
  const start = addDays(mon, -(OFFSET[day] ?? 1));
  return date >= start && date <= addDays(mon, 2);
}

// The 7 days before the planned week, up to today.
export function lookbackDates(mon, ref = today()) {
  return [1, 2, 3, 4, 5, 6, 7].map((i) => addDays(mon, -8 + i)).filter((d) => d <= ref);
}

export function weekSummary(dates, ref = today()) {
  const done = doneByDate();
  const n = (ds) => ds.reduce((s, d) => s + (done.get(d)?.length || 0), 0);
  const prev = dates.map((d) => addDays(d, -7));
  const build = habits().filter((h) => h.kind !== 'avoid' && h.builtin !== 'top3').map((h) => ({ h, r: rate(h, dates, ref), streak: streaks(h, ref).current }))
    .filter((x) => x.r.total > 0);
  const avoid = avoidHabits().map((h) => {
    const s = dates.map((d) => dayStatus(h, d, ref));
    return { h, clean: s.filter((x) => x === 'clean').length, slip: s.filter((x) => x === 'slip').length, logged: s.filter(Boolean).length };
  });
  const top3 = dates.map((d) => top3Outcome(d, ref)).filter(Boolean);
  return {
    tasks: n(dates), tasksPrev: n(prev),
    byCat: doneByCategory(dates, done),
    build, avoid,
    mustDo: top3.filter((s) => s === 'full' || s === 'min' || s === 'partial').length, top3Days: top3.length,
    chores: dates.reduce((s, d) => s + doneOnDate(d).length, 0),
  };
}

// ---------- priorities ----------
export const priorities = (mon) => weekRec(mon).priorities || [];
export function priorityDone(p) {
  if (p.taskId) { const t = get('tasks', p.taskId); if (t) return !!t.done; }
  return !!p.done;
}
export function addPriority(mon, text, taskId = null) {
  const list = priorities(mon);
  if (list.length >= 3 || !text.trim()) return false;
  if (taskId && list.some((p) => p.taskId === taskId)) return false;
  putWeek(mon, { priorities: [...list, { id: uid(), text: text.trim(), taskId, done: false }] });
  return true;
}
export const removePriority = (mon, id) => putWeek(mon, { priorities: priorities(mon).filter((p) => p.id !== id) });
export const togglePriority = (mon, id) =>
  putWeek(mon, { priorities: priorities(mon).map((p) => (p.id === id ? { ...p, done: !p.done } : p)) });

export const finishReview = (mon) => putWeek(mon, { reviewedAt: Date.now() });

export const daysUntil = (mon, ref = today()) => daysBetween(ref, mon);
