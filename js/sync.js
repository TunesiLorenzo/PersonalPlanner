// Sync with the Google Apps Script backend (apps-script/Code.gs).
// Local-first: every change is saved on the device immediately; this module pushes
// changed records in the background and pulls what other devices wrote.
import { dirtyRecords, applyRemote, hasDirty, subscribe, SCHEMA } from './store.js';

const CFG_KEY = 'planner.sync'; // per device, never synced: { url, key }
const RETRY_MS = 60 * 1000;
const POLL_MS = 5 * 60 * 1000;

// state: 'off' | 'idle' | 'syncing' | 'ok' | 'pending' | 'offline' | 'error'
let status = { state: getConfig() ? 'idle' : 'off', at: Number(localStorage.getItem('planner.sync.at')) || null, error: null };
const subs = new Set();
export const syncStatus = () => status;
export const syncSubscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };
function setStatus(s) { status = s; if (s.at) localStorage.setItem('planner.sync.at', String(s.at)); subs.forEach((f) => f()); }

export function getConfig() {
  try { return JSON.parse(localStorage.getItem(CFG_KEY)); } catch { return null; }
}
export function setConfig(cfg) {
  if (cfg) localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
  else localStorage.removeItem(CFG_KEY);
  setStatus({ state: cfg ? 'idle' : 'off', at: null, error: null });
}

const payload = (cfg, changes) => JSON.stringify({ key: cfg.key, changes: changes ? { ...changes, schema: SCHEMA } : null });

async function call(cfg, changes) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  let res;
  try {
    // text/plain keeps this a "simple" request: Apps Script can't answer CORS preflights.
    res = await fetch(cfg.url, {
      method: 'POST', redirect: 'follow', signal: ctrl.signal,
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: payload(cfg, changes),
    });
  } catch (e) {
    if (!navigator.onLine) throw new Error('offline');
    throw new Error(e.name === 'AbortError' ? 'Server took too long' :
      'Could not reach the sync server (check the URL, and that the deployment is shared with "Anyone")');
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new Error(`Server answered HTTP ${res.status}`);
  let data;
  try { data = JSON.parse(await res.text()); }
  catch { throw new Error('That URL is not the sync web app (it should end in /exec)'); }
  if (!data.ok) throw new Error(data.error === 'unauthorized' ? 'Wrong sync key' : data.error || 'Server error');
  return data;
}

// Ask the Apps Script to do something besides syncing (reminders: 'notify-test', 'reminders-preview').
export async function callAction(action, extra = {}) {
  const cfg = getConfig();
  if (!cfg) throw new Error('Connect sync first (More → Sync): reminders are sent by your Google script');
  const res = await fetch(cfg.url, {
    method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ key: cfg.key, action, ...extra }),
  }).catch(() => { throw new Error('Could not reach the sync server'); });
  let data;
  try { data = JSON.parse(await res.text()); } catch { throw new Error('Unexpected answer from the server. Is the script updated and redeployed?'); }
  if (data.ok && data.doc) throw new Error('Your Google script is the old version: paste the new Code.gs, run setupReminders once, then deploy a new version');
  if (!data.ok) throw new Error(data.error === 'unauthorized' ? 'Wrong sync key' : data.error === 'bad request' || !data.error ? 'Update the Google script (Code.gs) and deploy a new version' : data.error);
  return data;
}

// Used by Settings before saving a new connection.
export const testConnection = (cfg) => call(cfg, null);

let inflight = null;
let again = false;
let timer = null;

function schedule(ms) {
  clearTimeout(timer);
  timer = setTimeout(syncNow, ms);
}

export function syncNow() {
  const cfg = getConfig();
  if (!cfg) return Promise.resolve();
  if (inflight) { again = true; return inflight; }
  if (!navigator.onLine) { setStatus({ ...status, state: 'offline' }); return Promise.resolve(); }

  inflight = (async () => {
    setStatus({ ...status, state: 'syncing' });
    try {
      const pushed = dirtyRecords();
      const data = await call(cfg, Object.keys(pushed).length ? pushed : null);
      applyRemote(data.doc, pushed);
      setStatus({ state: hasDirty() ? 'pending' : 'ok', at: Date.now(), error: null });
    } catch (e) {
      const offline = e.message === 'offline';
      setStatus({ ...status, state: offline ? 'offline' : 'error', error: offline ? null : e.message });
      schedule(RETRY_MS);
    } finally {
      inflight = null;
      if (again || hasDirty()) { again = false; if (status.state !== 'error') schedule(800); }
    }
  })();
  return inflight;
}

// Last-chance push when the app is hidden/closed (fire-and-forget; resent next time anyway).
function flushOnHide() {
  const cfg = getConfig();
  if (!cfg || !hasDirty() || !navigator.sendBeacon) return;
  navigator.sendBeacon(cfg.url, new Blob([payload(cfg, dirtyRecords())], { type: 'text/plain;charset=utf-8' }));
}

let started = false;
export function startSync() {
  if (started) return;
  started = true;
  subscribe(() => { if (getConfig() && hasDirty() && !inflight) schedule(1500); });
  addEventListener('online', () => schedule(200));
  addEventListener('offline', () => getConfig() && setStatus({ ...status, state: 'offline' }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') schedule(200);
    else flushOnHide();
  });
  addEventListener('pagehide', flushOnHide);
  setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, POLL_MS);
  schedule(300);
}

export function describeStatus(s = status) {
  const ago = s.at ? timeAgo(s.at) : null;
  switch (s.state) {
    case 'off': return 'Sync off — data only on this device';
    case 'syncing': return 'Syncing…';
    case 'ok': return `Synced ${ago}`;
    case 'pending': return 'Changes waiting to sync';
    case 'offline': return 'Offline — changes saved on this device';
    case 'error': return `Sync problem: ${s.error}`;
    default: return ago ? `Last synced ${ago}` : 'Not synced yet';
  }
}

function timeAgo(ts) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString();
}
