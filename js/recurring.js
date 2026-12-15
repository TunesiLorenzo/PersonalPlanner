// Recurring needs: chores, errands and bills that come back on a rule.
//
// Record: { title, category, sub, note, order,
//   rule: { every: 'days', n } | { every: 'week', weekdays: ['Sat'] } | { every: 'month', monthDay: 1 },
//   start,        // first date it can be due (set when created; seeds have none -> today)
//   lastDone,     // logical date of the last completion
//   history,      // completion dates, newest last (kept to 120)
//   snoozeUntil } // pushed to this date without doing it
import { put, list, get, uid } from './store.js';
import { addDays, daysBetween, dayAbbr, parse, fmt, shortDate } from './dates.js';
import { today } from './model.js';

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const recurringItems = () => list('recurring').sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.title.localeCompare(b.title));

function monthDate(year, month, day) {
  const last = new Date(year, month + 1, 0).getDate(); // the 31st becomes the 30th/28th in short months
  return fmt(new Date(year, month, Math.min(day, last)));
}

// The first date on or after `from` that fits the rule.
function firstOnOrAfter(rule, from) {
  if (rule.every === 'week') {
    const days = rule.weekdays?.length ? rule.weekdays : ['Sat'];
    for (let i = 0; i < 7; i++) { const d = addDays(from, i); if (days.includes(dayAbbr(d))) return d; }
    return from;
  }
  if (rule.every === 'month') {
    const day = Math.max(1, Math.min(31, Number(rule.monthDay) || 1));
    const f = parse(from);
    const here = monthDate(f.getFullYear(), f.getMonth(), day);
    return here >= from ? here : monthDate(f.getFullYear(), f.getMonth() + 1, day);
  }
  return from;
}

// When the item is next due, before snoozing.
export function nextDue(r, ref = today()) {
  const rule = r.rule || { every: 'days', n: 7 };
  if (rule.every === 'days') {
    const n = Math.max(1, Number(rule.n) || 1);
    return r.lastDone ? addDays(r.lastDone, n) : (r.start || ref);
  }
  return firstOnOrAfter(rule, r.lastDone ? addDays(r.lastDone, 1) : (r.start || ref));
}

export const dueDate = (r, ref = today()) => {
  const d = nextDue(r, ref);
  return r.snoozeUntil && r.snoozeUntil > d ? r.snoozeUntil : d;
};

// { due, days: due - today, state: 'overdue' | 'today' | 'soon' | 'later', label }
export function dueInfo(r, ref = today()) {
  const due = dueDate(r, ref);
  const days = daysBetween(ref, due);
  const state = days < 0 ? 'overdue' : days === 0 ? 'today' : days <= 6 ? 'soon' : 'later';
  const label = days < 0 ? `${-days} day${days === -1 ? '' : 's'} overdue`
    : days === 0 ? 'due today' : days === 1 ? 'due tomorrow' : days <= 6 ? `due ${dayAbbr(due)}` : `due ${shortDate(due)}`;
  return { due, days, state, label };
}

export const doneOn = (r, date) => (r.history || []).includes(date);

// Due today or overdue, not yet done today.
export const dueNow = (ref = today()) => recurringItems().filter((r) => dueInfo(r, ref).days <= 0 && !doneOn(r, ref))
  .sort((a, b) => dueInfo(a, ref).days - dueInfo(b, ref).days);

// Coming up within `days` days (excluding what's due now).
export const dueWithin = (days, ref = today()) => recurringItems()
  .filter((r) => { const i = dueInfo(r, ref); return i.days > 0 && i.days <= days; })
  .sort((a, b) => dueInfo(a, ref).days - dueInfo(b, ref).days);

export const doneOnDate = (date) => recurringItems().filter((r) => doneOn(r, date));

export function completeRecurring(r, date = today()) {
  const history = [...(r.history || []).filter((d) => d !== date), date].sort().slice(-120);
  put('recurring', r.id, { history, lastDone: history[history.length - 1], snoozeUntil: null });
}

export function undoRecurring(r, date = today()) {
  const history = (r.history || []).filter((d) => d !== date);
  put('recurring', r.id, { history, lastDone: history[history.length - 1] || null });
}

export const snoozeRecurring = (r, to) => put('recurring', r.id, { snoozeUntil: to });

export function addRecurring(fields) {
  const id = uid();
  const order = Math.max(0, ...list('recurring').map((x) => x.order ?? 0)) + 1;
  put('recurring', id, { title: '', category: null, sub: null, note: '', rule: { every: 'days', n: 7 },
    start: today(), lastDone: null, history: [], snoozeUntil: null, order, ...fields });
  return id;
}

export function ruleText(rule = {}) {
  if (rule.every === 'week') {
    const days = WEEK.filter((d) => (rule.weekdays || []).includes(d));
    return days.length === 7 ? 'Every day' : `Every ${days.length ? days.join(', ') : 'Sat'}`;
  }
  if (rule.every === 'month') {
    const d = Number(rule.monthDay) || 1;
    const sfx = d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th';
    return `Monthly on the ${d}${sfx}`;
  }
  const n = Number(rule.n) || 1;
  return n === 1 ? 'Every day' : n === 7 ? 'Every 7 days' : `Every ${n} days`;
}

export const getRecurring = (id) => get('recurring', id);
