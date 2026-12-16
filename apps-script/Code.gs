/**
 * Planner sync backend (Google Apps Script web app).
 *
 * Stores the whole planner as one JSON file in a "Planner" folder in your Google Drive.
 * Each device POSTs the records it changed; the script merges them (newer `updatedAt`
 * wins, per record) under a lock and returns the full merged document.
 *
 * Setup (details in README.md → Deploy):
 *   1. Paste this file into a new project at https://script.google.com
 *   2. Run `setup` once → copy the sync key from the execution log
 *   3. Deploy → New deployment → Web app, Execute as: Me, Who has access: Anyone
 *   4. Paste the web app URL + sync key into the app (More → Sync)
 *   5. (Optional, phone reminders) Run `setupReminders` once, then set up More → Reminders
 *
 * After editing this file: Deploy → Manage deployments → edit → Version: New version.
 * (That keeps the same URL.)
 */

var COLLECTIONS = ['templates', 'days', 'tasks', 'recurring', 'habits', 'habitLog', 'weeks'];
var FOLDER_NAME = 'Planner';
var FILE_NAME = 'planner-data.json';
var BACKUP_PREFIX = 'planner-backup-';
var KEEP_BACKUPS = 14;

// Run once from the editor. Creates the data file and the sync key, then logs them.
function setup() {
  var props = PropertiesService.getScriptProperties();
  var key = props.getProperty('SYNC_KEY');
  if (!key) {
    key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    props.setProperty('SYNC_KEY', key);
  }
  var file = getDataFile_();
  Logger.log('Data file: ' + file.getUrl());
  Logger.log('Sync key (paste it into the app, keep it private): ' + key);
}

// Run this if the key ever leaks: every device must then be reconnected with the new key.
function rotateKey() {
  PropertiesService.getScriptProperties().deleteProperty('SYNC_KEY');
  setup();
}

// Health check: opening the web app URL in a browser shows this (no data is exposed).
function doGet() {
  return json_({ ok: true, app: 'planner-sync', version: 1 });
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'bad request' });
  }
  var key = PropertiesService.getScriptProperties().getProperty('SYNC_KEY');
  if (!key || body.key !== key) return json_({ ok: false, error: 'unauthorized' });
  if (body.action && body.action !== 'encrypted-read' && body.action !== 'encrypted-write') {
    if (readDoc_(getDataFile_()).format === 'planner-encrypted-v1') return json_({ ok: false, error: 'server reminders are unavailable with encrypted sync' });
    return json_(action_(body));
  }

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return json_({ ok: false, error: 'busy, try again' });
  try {
    var file = getDataFile_();
    var doc = readDoc_(file);
    var encrypted = doc.format === 'planner-encrypted-v1';
    if (body.action === 'encrypted-read' || body.action === 'encrypted-write') {
      var revision = revision_(file);
      if (body.action === 'encrypted-read') return json_({ ok: true, revision: revision, encrypted: encrypted, doc: doc });
      if (body.expectedRevision !== revision) return json_({ ok: false, error: 'conflict' });
      if (!validEnvelope_(body.envelope)) return json_({ ok: false, error: 'invalid encrypted snapshot' });
      backupIfDue_(file);
      doc = { format: 'planner-encrypted-v1', envelope: body.envelope };
      file.setContent(JSON.stringify(doc));
      return json_({ ok: true, revision: revision_(file) });
    }
    if (encrypted) return json_({ ok: false, error: 'encrypted sync requires an updated client' });
    var changes = body.changes;
    if (changes && typeof changes === 'object' && hasRecords_(changes)) {
      backupIfDue_(file);
      doc = merge_(doc, changes);
      file.setContent(JSON.stringify(doc));
    }
    return json_({ ok: true, doc: doc, serverTime: Date.now() });
  } finally {
    lock.releaseLock();
  }
}

// Revisions cover the exact stored bytes, including plaintext during migration.
function revision_(file) {
  var text = file.getBlob().getDataAsString('UTF-8');
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8));
}

function validEnvelope_(e) {
  var b64 = /^(?:[A-Za-z0-9+\/]{4})*(?:[A-Za-z0-9+\/]{2}==|[A-Za-z0-9+\/]{3}=)?$/;
  return e && typeof e === 'object' && Object.keys(e).sort().join(',') === 'ciphertext,iv,salt,version' && e.version === 1 && typeof e.salt === 'string' && e.salt.length === 24 && b64.test(e.salt) &&
    typeof e.iv === 'string' && e.iv.length === 16 && b64.test(e.iv) &&
    typeof e.ciphertext === 'string' && e.ciphertext.length >= 24 && e.ciphertext.length <= 10000000 && b64.test(e.ciphertext);
}

// ---------- merge (same rules as js/store.js) ----------

function newer_(a, b) {
  if (!a) return b;
  if (!b) return a;
  return (b.updatedAt || 0) > (a.updatedAt || 0) ? b : a;
}

function merge_(doc, changes) {
  var out = { schema: Math.max(doc.schema || 1, changes.schema || 1) };
  var settings = newer_(doc.settings, changes.settings);
  if (settings) out.settings = settings;
  COLLECTIONS.forEach(function (c) {
    var merged = {};
    var a = doc[c] || {}, b = changes[c] || {};
    Object.keys(a).forEach(function (id) { merged[id] = a[id]; });
    Object.keys(b).forEach(function (id) {
      var rec = b[id];
      if (rec && typeof rec === 'object') merged[id] = newer_(merged[id], rec);
    });
    out[c] = merged;
  });
  return out;
}

function hasRecords_(changes) {
  if (changes.settings) return true;
  return COLLECTIONS.some(function (c) { return changes[c] && Object.keys(changes[c]).length > 0; });
}

// ---------- Drive storage ----------

function getFolder_() {
  var it = DriveApp.getFoldersByName(FOLDER_NAME);
  return it.hasNext() ? it.next() : DriveApp.createFolder(FOLDER_NAME);
}

function getDataFile_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('FILE_ID');
  if (id) {
    try {
      var f = DriveApp.getFileById(id);
      if (!f.isTrashed()) return f;
    } catch (err) { /* deleted: create a new one below */ }
  }
  var file = getFolder_().createFile(FILE_NAME, JSON.stringify({ schema: 2 }), 'application/json');
  props.setProperty('FILE_ID', file.getId());
  return file;
}

function readDoc_(file) {
  var text = file.getBlob().getDataAsString('UTF-8');
  if (!text) return { schema: 2 };
  return JSON.parse(text);
}

// Before the first write of each day, keep a dated copy; prune old copies.
function backupIfDue_(file) {
  var props = PropertiesService.getScriptProperties();
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  if (props.getProperty('LAST_BACKUP') === today) return;
  var folder = getFolder_();
  file.makeCopy(BACKUP_PREFIX + today + '.json', folder);
  props.setProperty('LAST_BACKUP', today);

  var backups = [];
  var it = folder.searchFiles("title contains '" + BACKUP_PREFIX + "' and trashed = false");
  while (it.hasNext()) backups.push(it.next());
  backups.sort(function (a, b) { return a.getName() < b.getName() ? 1 : -1; }); // newest first
  backups.slice(KEEP_BACKUPS).forEach(function (f) { f.setTrashed(true); });
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// =====================================================================
// Phone reminders through ntfy (https://ntfy.sh)
//
// A time trigger runs `remind` every 5 minutes. It reads the planner file, works out
// today's reminders (same rules as the app) and sends the ones whose time has just
// passed. Messages never contain habit names or task titles: ntfy.sh topics are public
// to anyone who knows the name. Optional: Script Property NTFY_TOKEN (access token).
// =====================================================================

var REMIND_EVERY_MIN = 5;
var REMIND_WINDOW_MIN = 15; // sent on the first check within 15 min after its time; later = dropped
var DAY_ABBR_ = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Run once from the editor: asks for permission to send notifications, starts the 5-minute check.
function setupReminders() {
  stopReminders();
  ScriptApp.newTrigger('remind').timeBased().everyMinutes(REMIND_EVERY_MIN).create();
  Logger.log('Reminders on: checking every ' + REMIND_EVERY_MIN + ' minutes. Configure them in the app: More → Reminders.');
}

function stopReminders() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'remind') ScriptApp.deleteTrigger(t);
  });
}

function remind() { remindAt_(new Date()); }

function remindAt_(now) {
  var doc = readDoc_(getDataFile_());
  var s = doc.settings || {};
  var r = s.reminders || {};
  if (!r.enabled || !r.topic) return [];
  var clock = clock_(now, s);
  var due = dueReminders_(doc, clock.date).filter(function (m) {
    return m.min <= clock.min && clock.min < m.min + REMIND_WINDOW_MIN;
  });
  if (!due.length) return [];
  var props = PropertiesService.getScriptProperties();
  var all = JSON.parse(props.getProperty('REMINDERS_SENT') || '{}');
  var sent = all[clock.date] || {};
  var out = [];
  due.forEach(function (m) {
    if (sent[m.id]) return;
    if (sendNtfy_(r, m)) { sent[m.id] = 1; out.push(m.id); } // failed: retried on the next check
  });
  var keep = {};
  keep[clock.date] = sent;
  props.setProperty('REMINDERS_SENT', JSON.stringify(keep));
  return out;
}

// Requests from the app (already authorised by the sync key).
function action_(body) {
  if (body.action === 'notify-test') {
    var r = body.reminders || ((readDoc_(getDataFile_()).settings || {}).reminders) || {};
    if (!r.topic) return { ok: false, error: 'No ntfy topic set' };
    var scheduled;
    try {
      scheduled = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'remind'; });
    } catch (err) {
      return { ok: false, error: 'Run setupReminders once in the Apps Script editor first (it asks for permission).' };
    }
    var ok;
    try {
      ok = sendNtfy_(r, { title: 'Planner test', message: 'Notifications work. Reminders will arrive here.', tags: ['white_check_mark'] });
    } catch (err) {
      return { ok: false, error: 'Could not reach ntfy: ' + err.message };
    }
    return { ok: ok, scheduled: scheduled, error: ok ? null : 'ntfy refused the message (check the server, topic and token)' };
  }
  if (body.action === 'reminders-preview') {
    var doc = readDoc_(getDataFile_());
    var s = doc.settings || {};
    var clock = clock_(new Date(), s);
    var sent = (JSON.parse(PropertiesService.getScriptProperties().getProperty('REMINDERS_SENT') || '{}'))[clock.date] || {};
    var list = (s.reminders && s.reminders.enabled) ? dueReminders_(doc, clock.date) : [];
    list.sort(function (a, b) { return a.min - b.min; });
    return {
      ok: true, date: clock.date, now: fromMin_(clock.min), enabled: !!(s.reminders && s.reminders.enabled),
      items: list.map(function (m) { return { id: m.id, time: fromMin_(m.min), title: m.title, message: m.message, sent: !!sent[m.id] }; }),
    };
  }
  return { ok: false, error: 'unknown action' };
}

// Everything that should go out today (logical day), with its time in minutes.
function dueReminders_(doc, date) {
  var s = doc.settings || {};
  var r = s.reminders || {};
  var start = toMin_(s.dayStartsAt || '04:00');
  var list = [];
  function add(id, hhmm, title, message, tags) {
    var m = toMin_(hhmm);
    if (m == null || !message) return;
    list.push({ id: id, min: m < start ? m + 1440 : m, title: title, message: message, tags: tags || [] });
  }
  var info = dayInfo_(doc, date);
  if (r.morning !== false) add('morning', s.wakeTime || '07:30', 'Good morning', morningSummary_(doc, date, info), ['sunrise']);
  if (r.work !== false && info.startBy && info.stopAt) {
    add('work-start', info.startBy, 'Work starts now', 'Start with your must-do. Just the first step.', ['briefcase']);
    add('work-stop', info.stopAt, 'Work is over', 'Stop here and close the laptop.', ['checkered_flag']);
  }
  live_(doc.habits).forEach(function (h) {
    if (h.kind === 'avoid' || h.archived || h.builtin || !h.remind || !h.time) return;
    if (!scheduledOn_(h, date, info.type) || logged_(doc, date, h.id)) return;
    add('habit:' + h.id, h.time, 'Routine', h.remindText || 'Routine reminder (' + h.time + ')', ['alarm_clock']);
  });
  if (r.evening) {
    var n = unlogged_(doc, date, info.type);
    if (n) add('evening', r.evening, 'Evening check-in', n + ' item' + (n === 1 ? '' : 's') + ' to log for today.', ['memo']);
  }
  if (r.bedtime) add('bedtime', r.bedtime, 'Wind down', 'Time to wind down. Screens off soon.', ['crescent_moon']);
  if (r.review && reviewDue_(doc, date)) add('review', r.review, 'Weekly review', 'Ten minutes to look back and plan the week.', ['calendar']);
  return list;
}

// Counts only, never titles.
function morningSummary_(doc, date, info) {
  var tasks = live_(doc.tasks).filter(function (t) { return !t.done; });
  var planned = tasks.filter(function (t) { return t.when === date || (isDate_(t.when) && t.when < date); }).length;
  var hard = tasks.filter(function (t) { return t.due && t.dueKind === 'hard' && t.due <= date; }).length;
  var chores = live_(doc.recurring).filter(function (c) { return dueDate_(c, date) <= date && (c.history || []).indexOf(date) < 0; }).length;
  var rec = get_(doc, 'days', date) || {};
  var parts = [(info.tpl && info.tpl.name) || 'Today'];
  if (planned) parts.push(planned + ' task' + (planned === 1 ? '' : 's') + ' planned');
  if (hard) parts.push(hard + ' hard deadline' + (hard === 1 ? '' : 's') + ' due');
  if (chores) parts.push(chores + ' chore' + (chores === 1 ? '' : 's') + '/bill' + (chores === 1 ? '' : 's') + ' due');
  var text = parts.join(' · ') + '.';
  if (!(rec.top3 && rec.top3.length)) text += ' Pick your must-do.';
  return text;
}

function unlogged_(doc, date, type) {
  return live_(doc.habits).filter(function (h) {
    if (h.archived || h.builtin === 'top3' || h.showOnToday === false) return false;
    if (h.kind !== 'avoid' && !scheduledOn_(h, date, type)) return false;
    return !logged_(doc, date, h.id);
  }).length;
}

function logged_(doc, date, habitId) {
  var e = (doc.habitLog || {})[date + '|' + habitId];
  return !!(e && !e.deleted && e.status);
}

// ---------- the app's rules, mirrored (js/model.js, js/recurring.js, js/review.js) ----------

function live_(col) {
  return Object.keys(col || {}).map(function (k) { return col[k]; }).filter(function (x) { return x && !x.deleted; });
}
function get_(doc, col, id) {
  var x = id && doc[col] && doc[col][id];
  return x && !x.deleted ? x : null;
}

function dayType_(doc, date) {
  var rec = get_(doc, 'days', date) || {};
  if (get_(doc, 'templates', rec.type)) return rec.type;
  var abbr = dayAbbr_(date);
  var week = get_(doc, 'weeks', isoWeekId_(date));
  if (week && week.uniDays && week.uniDays.indexOf(abbr) >= 0 && get_(doc, 'templates', 'uni')) return 'uni';
  var tpls = live_(doc.templates).sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
  for (var i = 0; i < tpls.length; i++) if (tpls[i].days && tpls[i].days.indexOf(abbr) >= 0) return tpls[i].id;
  var def = (doc.settings || {}).defaultDayType;
  if (get_(doc, 'templates', def)) return def;
  return tpls[0] ? tpls[0].id : 'home';
}

function dayInfo_(doc, date) {
  var rec = get_(doc, 'days', date) || {};
  var type = dayType_(doc, date);
  var tpl = get_(doc, 'templates', type) || {};
  var pick = function (a, b) { return a !== undefined && a !== null ? a : b !== undefined && b !== null ? b : ''; };
  return { type: type, tpl: tpl, startBy: pick(rec.startBy, tpl.startWork), stopAt: pick(rec.stopAt, tpl.stopWork) };
}

function scheduledOn_(h, date, type) {
  if (h.kind === 'avoid') return true;
  return (!(h.days && h.days.length) || h.days.indexOf(dayAbbr_(date)) >= 0) &&
    (!(h.dayTypes && h.dayTypes.length) || h.dayTypes.indexOf(type) >= 0);
}

function dueDate_(c, ref) {
  var rule = c.rule || { every: 'days', n: 7 };
  var due;
  if (rule.every === 'days') {
    due = c.lastDone ? addDays_(c.lastDone, Math.max(1, Number(rule.n) || 1)) : (c.start || ref);
  } else {
    var from = c.lastDone ? addDays_(c.lastDone, 1) : (c.start || ref);
    if (rule.every === 'week') {
      var days = rule.weekdays && rule.weekdays.length ? rule.weekdays : ['Sat'];
      due = from;
      for (var i = 0; i < 7; i++) { var d = addDays_(from, i); if (days.indexOf(dayAbbr_(d)) >= 0) { due = d; break; } }
    } else {
      var day = Math.max(1, Math.min(31, Number(rule.monthDay) || 1));
      var p = from.split('-').map(Number);
      due = monthDate_(p[0], p[1] - 1, day);
      if (due < from) due = monthDate_(p[0], p[1], day);
    }
  }
  return c.snoozeUntil && c.snoozeUntil > due ? c.snoozeUntil : due;
}

function reviewDue_(doc, date) {
  var wd = weekdayNum_(date);
  var mon = addDays_(date, -((wd + 6) % 7));
  if (wd === 0 || wd >= 5) mon = addDays_(mon, 7);
  var week = get_(doc, 'weeks', isoWeekId_(mon));
  if (week && week.reviewedAt) return false;
  var offset = { Fri: 3, Sat: 2, Sun: 1, Mon: 0 }[(doc.settings || {}).reviewDay || 'Sun'];
  return date >= addDays_(mon, -(offset === undefined ? 1 : offset)) && date <= addDays_(mon, 2);
}

// ---------- dates (UTC arithmetic on "YYYY-MM-DD" strings) ----------

function isDate_(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); }
function utc_(s) { var p = s.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])); }
function ymd_(d) { return d.toISOString().slice(0, 10); }
function addDays_(s, n) { var d = utc_(s); d.setUTCDate(d.getUTCDate() + n); return ymd_(d); }
function weekdayNum_(s) { return utc_(s).getUTCDay(); }
function dayAbbr_(s) { return DAY_ABBR_[weekdayNum_(s)]; }
function monthDate_(y, m, day) {
  var last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return ymd_(new Date(Date.UTC(y, m, Math.min(day, last))));
}
function isoWeekId_(s) {
  var d = utc_(s);
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7)); // Thursday of this week
  var year = d.getUTCFullYear();
  var jan4 = new Date(Date.UTC(year, 0, 4));
  var week = 1 + Math.round(((d - jan4) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return year + '-W' + (week < 10 ? '0' : '') + week;
}
function toMin_(hhmm) {
  if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm)) return null;
  var p = hhmm.split(':').map(Number);
  return p[0] * 60 + p[1];
}
function fromMin_(m) {
  var h = Math.floor(m / 60) % 24, mm = m % 60;
  return (h < 10 ? '0' : '') + h + ':' + (mm < 10 ? '0' : '') + mm;
}

// Local time in the planner's time zone; before "day starts at" it is still yesterday.
function clock_(now, s) {
  var tz = s.timeZone || Session.getScriptTimeZone();
  var date = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  var min = toMin_(Utilities.formatDate(now, tz, 'HH:mm'));
  if (min < toMin_(s.dayStartsAt || '04:00')) { date = addDays_(date, -1); min += 1440; }
  return { date: date, min: min };
}

function sendNtfy_(r, m) {
  var server = (r.server || 'https://ntfy.sh').replace(/\/+$/, '');
  var body = { topic: r.topic, title: m.title, message: m.message, tags: m.tags || [], priority: m.priority || 3 };
  if (r.click) body.click = r.click;
  var headers = {};
  var token = PropertiesService.getScriptProperties().getProperty('NTFY_TOKEN');
  if (token) headers.Authorization = 'Bearer ' + token;
  var res = UrlFetchApp.fetch(server, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(body), headers: headers, muteHttpExceptions: true,
  });
  return res.getResponseCode() < 300;
}
