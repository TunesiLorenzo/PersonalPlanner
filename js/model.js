// Domain helpers on top of the store.
import { getDoc, get, list, put, uid } from './store.js';
import { logicalToday, isoWeekId, dayAbbr, isDate, addDays } from './dates.js';

export const today = () => logicalToday(getDoc().settings.dayStartsAt);

// ---------- Tasks ----------

export function addTask(fields) {
  const id = uid();
  put('tasks', id, { title: '', when: 'inbox', done: false, createdAt: Date.now(), ...fields });
  return id;
}

// "Email Anna about draft #admin" -> { title: "Email Anna about draft", tag: "admin" }
export function parseQuick(text) {
  let tag = null;
  const title = text
    .replace(/(^|\s)#([\p{L}\p{N}_-]+)/gu, (m, sp, t) => { if (!tag) tag = t.toLowerCase(); return sp; })
    .replace(/\s+/g, ' ')
    .trim();
  return { title, tag };
}

export const openTasks = () => list('tasks').filter((t) => !t.done);
export const tasksWhen = (when) => openTasks().filter((t) => t.when === when);
// Open tasks scheduled for a day before `date`.
export const carriedOver = (date) => openTasks().filter((t) => isDate(t.when) && t.when < date);

export function toggleDone(t) {
  put('tasks', t.id, { done: !t.done, doneAt: t.done ? null : Date.now() });
}
export const moveTask = (id, when) => put('tasks', id, { when });

const byCreated = (a, b) => (a.createdAt || 0) - (b.createdAt || 0);
export const sortTasks = (ts) => [...ts].sort((a, b) => {
  if (a.due && b.due) return a.due < b.due ? -1 : a.due > b.due ? 1 : byCreated(a, b);
  if (a.due) return -1;
  if (b.due) return 1;
  return byCreated(a, b);
});

// ---------- Days ----------

export function dayInfo(date) {
  const doc = getDoc();
  const rec = get('days', date) || {};
  const week = get('weeks', isoWeekId(date));
  const planned = week?.uniDays ? (week.uniDays.includes(dayAbbr(date)) ? 'uni' : 'home') : null;
  const type = rec.type || planned || doc.settings.defaultDayType || 'home';
  const tpl = get('templates', type) || {};
  const top3 = (rec.top3 || []).filter((id) => get('tasks', id));
  return {
    date, type, tpl, rec, top3,
    mustDo: top3.includes(rec.mustDo) ? rec.mustDo : top3[0] || null,
    startBy: rec.startBy || tpl.startWork,
    stopAt: rec.stopAt || tpl.stopWork,
  };
}

export const setDay = (date, patch) => put('days', date, patch);

export function addToTop3(date, taskId) {
  const info = dayInfo(date);
  if (info.top3.includes(taskId) || info.top3.length >= 3) return;
  const top3 = [...info.top3, taskId];
  setDay(date, { top3, mustDo: info.mustDo || taskId });
  const t = get('tasks', taskId);
  if (t && t.when !== date) moveTask(taskId, date);
}

export function removeFromTop3(date, taskId) {
  const info = dayInfo(date);
  const top3 = info.top3.filter((id) => id !== taskId);
  setDay(date, { top3, mustDo: info.mustDo === taskId ? top3[0] || null : info.mustDo });
}

// ---------- Habits ----------

export const habits = () => list('habits').sort((a, b) => (a.order || 0) - (b.order || 0));

// 'full' | 'min' | 'miss' | null (not recorded yet)
export function habitStatus(date, habit) {
  if (habit.auto === 'top3') {
    const info = dayInfo(date);
    if (!info.top3.length) return date < today() ? 'miss' : null;
    const tasks = info.top3.map((id) => get('tasks', id));
    if (tasks.every((t) => t.done)) return 'full';
    if (get('tasks', info.mustDo)?.done) return 'min';
    return date < today() ? 'miss' : null;
  }
  return get('habitLog', `${date}|${habit.id}`)?.status || null;
}

export const setHabit = (date, habitId, status) =>
  put('habitLog', `${date}|${habitId}`, { date, habit: habitId, status });

export const tomorrow = () => addDays(today(), 1);
