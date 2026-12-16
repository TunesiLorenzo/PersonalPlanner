import assert from 'node:assert/strict';

class Storage {
  data = new Map();
  getItem(k) { return this.data.get(k) ?? null; }
  setItem(k, v) { this.data.set(k, String(v)); }
  removeItem(k) { this.data.delete(k); }
}
globalThis.localStorage = new Storage();
globalThis.sessionStorage = new Storage();
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
const store = await import('../js/store.js');
const crypto = await import('../js/sync-crypto.js');
const sync = await import('../js/sync.js');
const passphrase = 'a long test passphrase';
let server = { schema: 3, tasks: { remote: { id: 'remote', title: 'Remote secret', updatedAt: 123 } } };
let revision = 0;
let forceConflict = false;
globalThis.fetch = async (_, options) => {
  const body = JSON.parse(options.body);
  if (body.key !== 'secret') return { ok: true, text: async () => JSON.stringify({ ok: false, error: 'unauthorized' }) };
  let result;
  if (body.action === 'encrypted-read') result = { ok: true, revision: String(revision), encrypted: server.format === 'planner-encrypted-v1', doc: server };
  else if (body.action === 'encrypted-write') {
    if (forceConflict) {
      forceConflict = false;
      const other = await crypto.decryptSnapshot(server.envelope, passphrase);
      other.tasks.other = { id: 'other', title: 'Other device', updatedAt: Date.now() };
      server = { format: 'planner-encrypted-v1', envelope: await crypto.encryptSnapshot(other, passphrase) };
      revision++;
    }
    if (body.expectedRevision !== String(revision)) result = { ok: false, error: 'conflict' };
    else { server = { format: 'planner-encrypted-v1', envelope: body.envelope }; result = { ok: true, revision: String(++revision) }; }
  } else result = { ok: false, error: 'encrypted sync requires an updated client' };
  return { ok: true, text: async () => JSON.stringify(result) };
};
const cfg = { url: 'https://example.test/exec', key: 'secret' };
store.put('tasks', 'local', { title: 'Local secret' });
await assert.rejects(sync.connectEncrypted(cfg, passphrase), /not encrypted/);
await sync.connectEncrypted(cfg, passphrase, true);
assert.equal(sync.getConfig().encrypted, true);
assert.equal(store.get('tasks', 'remote').title, 'Remote secret');
assert(!JSON.stringify(server).includes('secret'));
assert(!localStorage.getItem('planner.sync').includes(passphrase));
await assert.rejects(sync.connectEncrypted(cfg, 'wrong passphrase'), /Wrong passphrase/);
forceConflict = true;
store.put('tasks', 'local', { title: 'Changed locally' });
await sync.syncNow();
const final = await crypto.decryptSnapshot(server.envelope, passphrase);
assert.equal(final.tasks.local.title, 'Changed locally');
assert.equal(final.tasks.other.title, 'Other device');
assert.equal(store.get('tasks', 'other').title, 'Other device');
assert.equal(store.hasDirty(), false);
sync.lockEncryption();
await sync.syncNow();
assert.match(sync.syncStatus().error, /Unlock/);
console.log('Encrypted client migration, conflict and unlock tests passed');
