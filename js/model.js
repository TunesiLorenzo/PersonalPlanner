// Domain helpers on top of the store.
import { getDoc, get, list, put, uid } from './store.js';
import { logicalToday, isoWeekId, dayAbbr, isDate, addDays, weekday, weekDates } from './dates.js';

export const today = () => logicalToday(getDoc().settings.dayStartsAt);
export const tomorrow = () => addDays(today(), 1);

// Saturday of this weekend (today if it is already the weekend).
export function thisWeekend(from = today()) {
  const wd = weekday(from);
  return wd === 6 || wd === 0 ? from : addDays(from, 6 - wd);
}
// Next Saturday strictly after `from`.
export const nextWeekend = (from = today()) => addDays(from, ((6 - weekday(from) + 6) % 7) + 1);
// Next Monday strictly after `from`.
export const nextMonday = (from = today()) => addDays(from, ((8 - weekday(from)) % 7) || 7);

// ---------- Categories ----------

// Validated categorical palette (dataviz checker, dark surface #171b20): lightness band, chroma,
// colour-blind separation of neighbours and 3:1 contrast all pass. Order matters - keep it.
export const PALETTE = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
export const categories = () => getDoc().settings.categories || [];
export const findCat = (id) => categories().find((c) => c.id === id) || null;
export const findSub = (cat, subId) => cat?.subs?.find((s) => s.id === subId) || null;

// { cat, sub, color, label } for a task (cat/sub null if unset or deleted).
export function catOf(t) {
  const cat = findCat(t.category);
  const sub = findSub(cat, t.sub);
  return { cat, sub, color: cat?.color || null, label: cat ? (sub ? `${cat.name} · ${sub.name}` : cat.name) : '' };
}

const norm = (s) => s.toLowerCase().replace(/[\s_-]+/g, '');

// "#writing", "#work", "#work/writing" -> { category, sub } or null.
export function resolveCategoryWord(word) {
  const w = word.toLowerCase();
  const cats = categories();
  if (w.includes('/')) {
    const [c, s] = w.split('/');
    const cat = cats.find((x) => norm(x.name) === norm(c) || x.id === c);
    if (!cat) return null;
    const sub = cat.subs.find((x) => norm(x.name) === norm(s) || x.id === s);
    return { category: cat.id, sub: sub?.id || null };
  }
  for (const cat of cats) {
    const sub = cat.subs.find((x) => norm(x.name) === norm(w));
    if (sub) return { category: cat.id, sub: sub.id };
  }
  const cat = cats.find((x) => norm(x.name) === norm(w));
  return cat ? { category: cat.id, sub: null } : null;
}

export const saveCategories = (cats) => put('settings', null, { categories: cats });
export const countTasksInCategory = (catId, subId = null) =>
  list('tasks').filter((t) => !t.done && t.category === catId && (!subId || t.sub === subId)).length;

// ---------- Tasks ----------

export function addTask(fields) {
  const id = uid();
  put('tasks', id, { title: '', when: 'inbox', done: false, createdAt: Date.now(), dueKind: 'flex', postponed: 0, ...fields });
  return id;
}

// "Draft intro #writing" -> { title: "Draft intro", category: "work", sub: "writing" }
// Unknown #words are left in the title.
export function parseQuick(text) {
  let found = null;
  const title = text
    .replace(/(^|\s)#([\p{L}\p{N}_/-]+)/gu, (m, sp, word) => {
      const r = !found && resolveCategoryWord(word);
      if (r) { found = r; return sp; }
      return m;
    })
    .replace(/\s+/g, ' ')
    .trim();
  return { title, category: found?.category || null, sub: found?.sub || null };
}

export const openTasks = () => list('tasks').filter((t) => !t.done);
export const tasksWhen = (when) => openTasks().filter((t) => t.when === when);
// Open tasks scheduled for a day before `date`.
export const carriedOver = (date) => openTasks().filter((t) => isDate(t.when) && t.when < date);

export function toggleDone(t) {
  put('tasks', t.id, { done: !t.done, doneAt: t.done ? null : Date.now(), backfilled: false });
}
export const moveTask = (id, when) => put('tasks', id, { when });

// Deadline state: null | 'hard-over' | 'hard-today' | 'hard-soon' | 'flex-over' | 'flex-today'
export function deadlineState(t, ref = today()) {
  if (!t.due || t.done) return null;
  const hard = t.dueKind === 'hard';
  if (t.due < ref) return hard ? 'hard-over' : 'flex-over';
  if (t.due === ref) return hard ? 'hard-today' : 'flex-today';
  if (hard && t.due <= addDays(ref, 3)) return 'hard-soon';
  return null;
}

// Push a flexible deadline (and the planned day, if any) to a later date.
export function postpone(t, to) {
  const patch = { due: to, postponed: (t.postponed || 0) + 1 };
  if (isDate(t.when) && t.when < to) patch.when = to;
  put('tasks', t.id, patch);
}

const byCreated = (a, b) => (a.createdAt || 0) - (b.createdAt || 0);
export const sortTasks = (ts) => [...ts].sort((a, b) => {
  if (a.due && b.due) return a.due < b.due ? -1 : a.due > b.due ? 1 : byCreated(a, b);
  if (a.due) return -1;
  if (b.due) return 1;
  return byCreated(a, b);
});

// Group open tasks by deadline for the "All open" view.
export function groupByDeadline(ts, ref = today()) {
  const weekEnd = weekDates(ref)[6];
  const groups = { overdue: [], week: [], later: [], none: [] };
  for (const t of sortTasks(ts)) {
    if (!t.due) groups.none.push(t);
    else if (t.due < ref) groups.overdue.push(t);
    else if (t.due <= weekEnd) groups.week.push(t);
    else groups.later.push(t);
  }
  return groups;
}

// ---------- Day templates (day types) ----------

export const BUILTIN_TEMPLATES = ['uni', 'home', 'rest'];
export const templates = () => list('templates').sort((a, b) => (a.order || 0) - (b.order || 0));
export const templateShort = (id) => { const t = get('templates', id); return t ? t.short || t.name : id; };
// Options for day-type pickers: full names while they fit, short labels beyond three.
export const typeOptions = (short = false) => {
  const ts = templates();
  return ts.map((t) => ({ v: t.id, label: short || ts.length > 3 ? t.short || t.name : t.name }));
};

// Which template a day uses: picked for that day > weekly plan > weekday default > settings default.
export function dayType(date, rec = get('days', date) || {}) {
  const ok = (id) => id && get('templates', id);
  if (ok(rec.type)) return rec.type;
  const week = get('weeks', isoWeekId(date));
  if (week?.uniDays?.includes(dayAbbr(date)) && ok('uni')) return 'uni';
  const byWeekday = templates().find((t) => t.days?.includes(dayAbbr(date)));
  if (byWeekday) return byWeekday.id;
  const def = getDoc().settings.defaultDayType;
  return ok(def) ? def : templates()[0]?.id || 'home';
}

export function saveTemplate(id, patch) { put('templates', id, patch); }

// A weekday can default to only one template.
export function setTemplateWeekdays(id, days) {
  for (const t of templates()) {
    if (t.id === id) continue;
    const keep = (t.days || []).filter((d) => !days.includes(d));
    if (keep.length !== (t.days || []).length) put('templates', t.id, { days: keep });
  }
  put('templates', id, { days });
}

export function duplicateTemplate(id) {
  const src = get('templates', id);
  const nid = uid();
  const order = Math.max(0, ...templates().map((t) => t.order || 0)) + 1;
  put('templates', nid, {
    name: `${src.name} (copy)`, short: `${src.short || src.name}*`, order, days: [],
    startWork: src.startWork || '', stopWork: src.stopWork || '', blocks: (src.blocks || []).map((b) => ({ ...b })),
  });
  return nid;
}

export const sortBlocks = (blocks) => [...blocks].sort((a, b) => (a.start || '99') < (b.start || '99') ? -1 : (a.start || '99') > (b.start || '99') ? 1 : 0);

// ---------- Days ----------

export function dayInfo(date) {
  const rec = get('days', date) || {};
  const type = dayType(date, rec);
  const tpl = get('templates', type) || {};
  const top3 = (rec.top3 || []).filter((id) => get('tasks', id));
  return {
    date, type, tpl, rec, top3,
    mustDo: top3.includes(rec.mustDo) ? rec.mustDo : top3[0] || null,
    startBy: rec.startBy ?? tpl.startWork ?? '',
    stopAt: rec.stopAt ?? tpl.stopWork ?? '',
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

// ---------- Habits & routine ----------

export const SLOTS = [['morning', 'Morning'], ['daytime', 'During the day'], ['evening', 'Evening']];
export const habits = () => list('habits').filter((h) => !h.archived).sort((a, b) => (a.order || 0) - (b.order || 0));
export const allHabits = () => list('habits').sort((a, b) => (a.order || 0) - (b.order || 0));

export function scheduledOn(h, date, dayType) {
  if (h.kind === 'avoid') return true;
  return (!h.days?.length || h.days.includes(dayAbbr(date))) && (!h.dayTypes?.length || h.dayTypes.includes(dayType));
}

const byTime = (a, b) => (a.time || '99') < (b.time || '99') ? -1 : (a.time || '99') > (b.time || '99') ? 1 : (a.order || 0) - (b.order || 0);

// Routine items (build habits) shown on Today for a slot.
export function routineFor(date, slot, dayType) {
  return habits()
    .filter((h) => h.kind !== 'avoid' && h.builtin !== 'top3' && h.showOnToday !== false
      && (h.slot || 'morning') === slot && scheduledOn(h, date, dayType))
    .sort(byTime);
}
export const avoidHabits = () => habits().filter((h) => h.kind === 'avoid');

// build: 'full' | 'min' | 'partial' | 'miss' | null;  avoid: 'clean' | 'slip' | null
export function habitStatus(date, habit) {
  if (habit.builtin === 'top3') {
    const info = dayInfo(date);
    if (!info.top3.length) return date < today() ? 'miss' : null;
    const tasks = info.top3.map((id) => get('tasks', id));
    if (tasks.every((t) => t.done)) return 'full';
    if (get('tasks', info.mustDo)?.done) return habit.noMin ? 'partial' : 'min';
    return date < today() ? 'miss' : null;
  }
  return get('habitLog', `${date}|${habit.id}`)?.status || null;
}
export const habitEntry = (date, habitId) => get('habitLog', `${date}|${habitId}`);

export const setHabit = (date, habitId, status, extra = {}) =>
  put('habitLog', `${date}|${habitId}`, { date, habit: habitId, status, ...extra });

// Routine items done several times a day ("Drink water x8").
export const targetOf = (h) => Math.max(1, Number(h.target) || 1);
export const minCountOf = (h) => (h.noMin ? null : Math.min(targetOf(h), Math.max(1, Number(h.minCount) || Math.ceil(targetOf(h) / 2))));
export function statusForCount(h, count) {
  if (count >= targetOf(h)) return 'full';
  const min = minCountOf(h);
  if (min && count >= min) return 'min';
  return count > 0 ? 'partial' : null;
}
export function setHabitCount(date, h, count) {
  const c = Math.max(0, Math.min(99, count));
  setHabit(date, h.id, statusForCount(h, c), { count: c });
}

export function addHabit(kind) {
  const id = uid();
  const order = Math.max(0, ...allHabits().map((h) => h.order || 0)) + 1;
  put('habits', id, kind === 'avoid'
    ? { kind, name: '', countable: false, unit: '', showOnToday: true, order }
    : { kind, name: '', slot: 'evening', time: '', minimum: '', days: [], dayTypes: [], showOnToday: true, order });
  return id;
}

// Swap a habit with its neighbour of the same kind (dir = -1 up, +1 down).
export function moveHabit(id, dir) {
  const h = get('habits', id);
  const same = allHabits().filter((x) => (x.kind === 'avoid') === (h.kind === 'avoid'));
  const i = same.findIndex((x) => x.id === id);
  const other = same[i + dir];
  if (!other) return;
  const a = h.order || 0, b = other.order || 0;
  put('habits', id, { order: a === b ? b + dir : b });
  put('habits', other.id, { order: a });
}
