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

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return json_({ ok: false, error: 'busy, try again' });
  try {
    var file = getDataFile_();
    var doc = readDoc_(file);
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
