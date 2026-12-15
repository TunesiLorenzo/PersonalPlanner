// Local-first document store.
// The whole planner is one JSON document. Every record carries `updatedAt`;
// deletes are tombstones (`deleted: true`). Merging two documents keeps the
// newer version of each record, so phone and PC converge.

export const COLLECTIONS = ['templates', 'days', 'tasks', 'recurring', 'habits', 'habitLog', 'weeks'];
const KEY = 'planner.v1.doc';
const DIRTY_KEY = 'planner.v1.dirty';

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// Defaults have updatedAt 0, so anything already synced from another device wins over them.
export function defaultDoc() {
  const r = (o) => ({ ...o, updatedAt: 0 });
  return {
    schema: 1,
    settings: r({
      wakeTime: '07:30',
      dayStartsAt: '04:00',
      defaultDayType: 'home',
      tags: ['paper', 'experiment', 'admin', 'personal'],
    }),
    templates: {
      uni: r({
        id: 'uni', name: 'University day', startWork: '09:00', stopWork: '17:00',
        blocks: [
          { start: '07:30', end: '07:50', label: 'Wake, water, no phone', note: '' },
          { start: '07:50', end: '08:05', label: 'Walk to the station', note: 'Counts as morning movement' },
          { start: '08:05', end: '09:00', label: 'Commute', note: 'Read a paper, triage email, light tasks' },
          { start: '09:00', end: '12:30', label: 'Deep work', note: 'Must-do first' },
          { start: '12:30', end: '13:30', label: 'Lunch', note: '' },
          { start: '13:30', end: '17:00', label: 'Meetings, lab, admin', note: '' },
          { start: '17:00', end: '18:00', label: 'Commute home', note: 'Light tasks, plan tomorrow' },
          { start: '22:30', end: '23:00', label: 'Wind down', note: 'Phone out of the bedroom' },
        ],
      }),
      home: r({
        id: 'home', name: 'Home day', startWork: '09:00', stopWork: '17:30',
        blocks: [
          { start: '07:30', end: '07:45', label: 'Wake, water, no phone', note: '' },
          { start: '07:45', end: '08:15', label: 'Morning walk', note: 'Outside, even 2 minutes counts' },
          { start: '08:15', end: '09:00', label: 'Breakfast, plan the day', note: '' },
          { start: '09:00', end: '12:30', label: 'Deep work', note: 'Must-do first' },
          { start: '12:30', end: '13:30', label: 'Lunch + walk', note: '' },
          { start: '13:30', end: '17:30', label: 'Work block 2', note: 'Admin, meetings, lighter tasks' },
          { start: '17:30', end: '17:45', label: 'Shutdown', note: 'Plan tomorrow, close the laptop' },
          { start: '22:30', end: '23:00', label: 'Wind down', note: 'Phone out of the bedroom' },
        ],
      }),
    },
    habits: {
      wake: r({ id: 'wake', name: 'Wake on time', minimum: 'Up within 30 min of target', order: 1 }),
      move: r({ id: 'move', name: 'Morning movement', minimum: '2-minute walk outside', order: 2 }),
      phone: r({ id: 'phone', name: 'Phone out of bedroom', minimum: 'Phone across the room', order: 3 }),
      top3: r({ id: 'top3', name: 'Top 3 done', minimum: 'Must-do done', auto: 'top3', order: 4 }),
    },
    days: {}, tasks: {}, recurring: {}, habitLog: {}, weeks: {},
  };
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return mergeDocs(defaultDoc(), JSON.parse(raw));
  } catch (e) { console.error('Could not load local data', e); }
  return defaultDoc();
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

const newer = (a, b) => (!a ? b : !b ? a : (b.updatedAt || 0) > (a.updatedAt || 0) ? b : a);

export function mergeDocs(a, b) {
  const out = { schema: Math.max(a.schema || 1, b.schema || 1), settings: newer(a.settings, b.settings) };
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
  persist();
  notify();
}

export const hasDirty = () => dirty.size > 0;

// Backup import: merge a full document in and mark everything dirty so it gets pushed.
export function importDoc(other) {
  doc = mergeDocs(doc, other);
  dirty.add('settings');
  for (const c of COLLECTIONS) for (const id of Object.keys(doc[c])) dirty.add(`${c}/${id}`);
  persist();
  notify();
}
