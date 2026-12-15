// Local-first document store.
// The whole planner is one JSON document. Every record carries `updatedAt`;
// deletes are tombstones (`deleted: true`). Merging two documents keeps the
// newer version of each record, so phone and PC converge.

export const SCHEMA = 3;
export const COLLECTIONS = ['templates', 'days', 'tasks', 'recurring', 'habits', 'habitLog', 'weeks'];
const KEY = 'planner.v1.doc';
const DIRTY_KEY = 'planner.v1.dirty';

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// Defaults have updatedAt 0, so anything already synced from another device wins over them.
export function defaultDoc() {
  const r = (o) => ({ ...o, updatedAt: 0 });
  return {
    schema: SCHEMA,
    settings: r({
      wakeTime: '07:30',
      dayStartsAt: '04:00',
      defaultDayType: 'home',
      reviewDay: 'Sun',
      // Phone reminders via ntfy, sent by the Apps Script (step 7). Times '' = off.
      reminders: { enabled: false, server: 'https://ntfy.sh', topic: '', click: '',
        morning: true, work: true, evening: '21:30', bedtime: '23:00', review: '19:00' },
      timeZone: '',
      categories: [
        { id: 'work', name: 'Work', color: '#338ced', subs: [
          { id: 'research', name: 'Research' }, { id: 'writing', name: 'Writing' },
          { id: 'teaching', name: 'Teaching' }, { id: 'admin', name: 'Admin' }] },
        { id: 'hobby', name: 'Hobby', color: '#e24d8b', subs: [{ id: 'cosplay', name: 'Cosplay' }] },
        { id: 'chore', name: 'Chore', color: '#d28e05', subs: [{ id: 'home', name: 'Home' }, { id: 'errands', name: 'Errands' }] },
        { id: 'personal', name: 'Personal', color: '#9887ef', subs: [{ id: 'health', name: 'Health' }, { id: 'money', name: 'Money' }] },
      ],
    }),
    templates: {
      uni: r({
        id: 'uni', name: 'University day', short: 'Uni', order: 1, days: [], startWork: '09:00', stopWork: '17:00',
        blocks: [
          { start: '07:30', end: '07:50', label: 'Wake, water, no phone', note: '' },
          { start: '07:50', end: '08:05', label: 'Walk to the station', note: 'Counts as morning movement' },
          { start: '08:05', end: '09:00', label: 'Commute', note: 'Read a paper, triage email, light tasks' },
          { start: '09:00', end: '12:30', label: 'Deep work', note: 'Must-do first' },
          { start: '12:30', end: '13:30', label: 'Lunch', note: '' },
          { start: '13:30', end: '17:00', label: 'Meetings, lab, admin', note: '' },
          { start: '17:00', end: '18:00', label: 'Commute home', note: 'Light tasks, plan tomorrow' },
          { start: '19:00', end: '19:45', label: 'Exercise + stretch', note: '' },
          { start: '22:30', end: '23:00', label: 'Wind down', note: 'Phone out of the bedroom' },
        ],
      }),
      home: r({
        id: 'home', name: 'Home day', short: 'Home', order: 2, days: [], startWork: '09:00', stopWork: '17:30',
        blocks: [
          { start: '07:30', end: '07:45', label: 'Wake, water, no phone', note: '' },
          { start: '07:45', end: '09:00', label: 'Daylight, breakfast, plan the day', note: '' },
          { start: '09:00', end: '12:30', label: 'Deep work', note: 'Must-do first' },
          { start: '12:30', end: '13:30', label: 'Lunch + walk', note: '' },
          { start: '13:30', end: '17:30', label: 'Work block 2', note: 'Admin, meetings, lighter tasks' },
          { start: '17:30', end: '17:45', label: 'Shutdown', note: 'Plan tomorrow, close the laptop' },
          { start: '19:00', end: '19:45', label: 'Exercise + stretch', note: '' },
          { start: '22:30', end: '23:00', label: 'Wind down', note: 'Phone out of the bedroom' },
        ],
      }),
      rest: r({
        id: 'rest', name: 'Rest day', short: 'Rest', order: 3, days: ['Sat', 'Sun'], startWork: '', stopWork: '',
        blocks: [
          { start: '08:30', end: '09:00', label: 'Slow morning', note: 'Daylight first, phone later' },
          { start: '10:00', end: '12:00', label: 'Chores & errands', note: 'The weekend jobs' },
          { start: '12:30', end: '13:30', label: 'Lunch', note: '' },
          { start: '15:00', end: '17:00', label: 'Hobby time', note: 'Cosplay, reading, outside' },
          { start: '19:00', end: '19:45', label: 'Exercise + stretch', note: '' },
          { start: '22:30', end: '23:00', label: 'Wind down', note: 'Phone out of the bedroom' },
        ],
      }),
    },
    // kind: 'build' (do it) | 'avoid' (cut back). slot: morning | daytime | evening.
    // days: [] = every day, else ['Mon', ...]. dayTypes: [] = all day types, else template ids (['uni'], ['home', 'rest']).
    habits: {
      wake: r({ id: 'wake', builtin: 'wake', kind: 'build', name: 'Wake on time', slot: 'morning',
        minimum: 'Up within 30 min of target', days: [], dayTypes: [], showOnToday: true, order: 1 }),
      exercise: r({ id: 'exercise', kind: 'build', name: 'Exercise + stretch', slot: 'evening', time: '19:00',
        minimum: '5 minutes of stretching', days: [], dayTypes: [], showOnToday: true, order: 2 }),
      phone: r({ id: 'phone', kind: 'build', name: 'Phone out of bedroom', slot: 'evening', time: '22:30',
        minimum: 'Phone across the room', days: [], dayTypes: [], showOnToday: true, order: 3 }),
      top3: r({ id: 'top3', builtin: 'top3', kind: 'build', name: 'Top 3 done', slot: 'daytime',
        minimum: 'Must-do done', days: [], dayTypes: [], showOnToday: false, order: 4 }),
      snack: r({ id: 'snack', kind: 'avoid', name: 'Oversnacking', countable: false, showOnToday: true, order: 10 }),
      drink: r({ id: 'drink', kind: 'avoid', name: 'Drinking', countable: true, unit: 'drinks', showOnToday: true, order: 11 }),
      porn: r({ id: 'porn', kind: 'avoid', name: 'Porn', countable: false, showOnToday: false, order: 12 }),
    },
    // Recurring needs (step 4). Examples; edit or delete them. No start date = due from the first day you see them.
    recurring: {
      groceries: r({ id: 'groceries', title: 'Groceries', category: 'chore', sub: 'errands', note: '', order: 1,
        rule: { every: 'week', weekdays: ['Sat'] }, start: null, lastDone: null, history: [], snoozeUntil: null }),
      laundry: r({ id: 'laundry', title: 'Laundry', category: 'chore', sub: 'home', note: '', order: 2,
        rule: { every: 'days', n: 5 }, start: null, lastDone: null, history: [], snoozeUntil: null }),
      rent: r({ id: 'rent', title: 'Pay rent', category: 'personal', sub: 'money', note: '', order: 3,
        rule: { every: 'month', monthDay: 1 }, start: null, lastDone: null, history: [], snoozeUntil: null }),
    },
    days: {}, tasks: {}, habitLog: {}, weeks: {},
  };
}

// Upgrade documents saved by older versions of the app.
function migrate(saved) {
  if ((saved.schema || 1) < 2) {
    // v1 had flat tags and a hard-coded "morning movement" habit.
    const tagMap = { paper: ['work', 'writing'], experiment: ['work', 'research'], admin: ['work', 'admin'], personal: ['personal', null] };
    for (const t of Object.values(saved.tasks || {})) {
      if (t.tag && !t.category) { const [c, s] = tagMap[t.tag] || [null, null]; t.category = c; t.sub = s; }
      delete t.tag;
    }
    if (saved.settings) delete saved.settings.tags;
    for (const id of ['move', 'wake', 'phone', 'top3']) if (saved.habits?.[id]?.updatedAt === 0) delete saved.habits[id];
    saved.schema = 2;
  }
  // v2 pastel category colours -> the validated chart palette. Runs every time (idempotent),
  // so a device still on an old version can't sync the old colours back in.
  const map = { '#7aa7d9': '#338ced', '#82b8a5': '#00a888', '#d3a964': '#d28e05', '#d98fa6': '#e24d8b', '#b59ad9': '#9887ef',
    '#d07a70': '#eb6263', '#8fc3d9': '#338ced', '#a9b97a': '#0aac23', '#c9a27e': '#e76624' };
  for (const c of saved.settings?.categories || []) if (map[c.color]) c.color = map[c.color];
  if (saved.schema < 3) saved.schema = 3;
  return saved;
}

function load() {
  const raw = localStorage.getItem(KEY);
  if (!raw) return defaultDoc();
  try {
    return mergeDocs(defaultDoc(), migrate(JSON.parse(raw)));
  } catch (e) {
    // Never silently lose data: keep the unreadable copy before starting fresh.
    console.error('Could not load local data', e);
    localStorage.setItem(`${KEY}.unreadable-${Date.now()}`, raw);
    return defaultDoc();
  }
}

let doc = load();
let dirty = new Set(JSON.parse(localStorage.getItem(DIRTY_KEY) || '[]'));
const subs = new Set();

function persist() {
  localStorage.setItem(KEY, JSON.stringify(doc));
  localStorage.setItem(DIRTY_KEY, JSON.stringify([...dirty]));
}
function notify() { subs.forEach((f) => f()); }

export const getDoc = () => doc;
export const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };

export const get = (col, id) => { const r = doc[col][id]; return r && !r.deleted ? r : null; };
export const list = (col) => Object.values(doc[col]).filter((r) => !r.deleted);

// Create or update a record (or patch settings when col === 'settings').
export function put(col, id, patch) {
  const now = Date.now();
  if (col === 'settings') {
    doc = { ...doc, settings: { ...doc.settings, ...patch, updatedAt: now } };
    dirty.add('settings');
  } else {
    const prev = doc[col][id] || {};
    doc = { ...doc, [col]: { ...doc[col], [id]: { ...prev, ...patch, id, updatedAt: Math.max(now, (prev.updatedAt || 0) + 1) } } };
    dirty.add(`${col}/${id}`);
  }
  persist();
  notify();
}
export const remove = (col, id) => put(col, id, { deleted: true });

function newer(a, b) { return !a ? b : !b ? a : (b.updatedAt || 0) > (a.updatedAt || 0) ? b : a; }

export function mergeDocs(a, b) {
  // Settings saved by an older version may lack newer keys: fill them from the defaults.
  const settings = { ...defaultDoc().settings, ...newer(a.settings, b.settings) };
  const out = { schema: Math.max(a.schema || 1, b.schema || 1), settings };
  for (const c of COLLECTIONS) {
    out[c] = { ...(a[c] || {}) };
    for (const [id, rec] of Object.entries(b[c] || {})) out[c][id] = newer(out[c][id], rec);
  }
  return out;
}

// ---- Sync support (used by sync.js) ----

// The records changed locally since the last successful push.
export function dirtyRecords() {
  const out = {};
  for (const key of dirty) {
    if (key === 'settings') { out.settings = doc.settings; continue; }
    const [col, ...rest] = key.split('/');
    const id = rest.join('/');
    if (!doc[col]?.[id]) continue;
    (out[col] ||= {})[id] = doc[col][id];
  }
  return out;
}

// Merge a document from the server; clear dirty flags for records the server now has.
export function applyRemote(remote, pushed) {
  remote = migrate(remote || {});
  doc = mergeDocs(doc, remote);
  if (pushed) {
    for (const key of [...dirty]) {
      if (key === 'settings') {
        if (pushed.settings && doc.settings.updatedAt <= pushed.settings.updatedAt) dirty.delete(key);
        continue;
      }
      const [col, ...rest] = key.split('/');
      const id = rest.join('/');
      const sent = pushed[col]?.[id];
      if (sent && (doc[col][id]?.updatedAt || 0) <= sent.updatedAt) dirty.delete(key);
    }
  }
  // Records still at their built-in defaults were never edited, so never pushed. Send the ones
  // the server lacks (unchanged, updatedAt 0: any real edit still wins) so its copy is complete;
  // the phone reminders in Apps Script read it.
  if (remote) {
    for (const col of ['templates', 'habits', 'recurring']) {
      for (const id of Object.keys(doc[col])) if (!remote[col]?.[id]) dirty.add(`${col}/${id}`);
    }
    if (!remote.settings) dirty.add('settings');
  }
  persist();
  notify();
}

export const hasDirty = () => dirty.size > 0;

// Backup import: merge a full document in and mark everything dirty so it gets pushed.
export function importDoc(other) {
  doc = mergeDocs(doc, migrate(other));
  dirty.add('settings');
  for (const c of COLLECTIONS) for (const id of Object.keys(doc[c])) dirty.add(`${c}/${id}`);
  persist();
  notify();
}
