import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

let content = JSON.stringify({ schema: 3, tasks: { a: { title: 'Private' } } });
let backups = 0;
const file = { getBlob: () => ({ getDataAsString: () => content }), setContent: (s) => { content = s; } };
const context = {
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'secret' }) },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  ContentService: { createTextOutput: (s) => ({ s, setMimeType() { return this; } }), MimeType: { JSON: 'json' } },
  Utilities: { DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
    computeDigest: (_, text) => createHash('sha256').update(text).digest(), base64Encode: (b) => Buffer.from(b).toString('base64') },
};
vm.createContext(context);
vm.runInContext(await readFile(new URL('../apps-script/Code.gs', import.meta.url), 'utf8'), context);
context.getDataFile_ = () => file;
context.backupIfDue_ = () => { backups++; };
const post = (body) => JSON.parse(context.doPost({ postData: { contents: JSON.stringify({ key: 'secret', ...body }) } }).s);
const envelope = { version: 1, salt: Buffer.alloc(16).toString('base64'), iv: Buffer.alloc(12).toString('base64'), ciphertext: Buffer.alloc(32).toString('base64') };
const initial = post({ action: 'encrypted-read' });
assert.equal(initial.encrypted, false);
assert.equal(initial.doc.tasks.a.title, 'Private');
assert.equal(post({ action: 'encrypted-write', expectedRevision: 'stale', envelope }).error, 'conflict');
assert.equal(post({ action: 'encrypted-write', expectedRevision: initial.revision, envelope: { ...envelope, plaintext: 'leak' } }).error, 'invalid encrypted snapshot');
assert.equal(backups, 0);
const saved = post({ action: 'encrypted-write', expectedRevision: initial.revision, envelope });
assert.equal(saved.ok, true);
assert.equal(backups, 1);
assert(!content.includes('Private'));
assert.equal(post({ changes: { tasks: { b: { title: 'plaintext' } } } }).error, 'encrypted sync requires an updated client');
assert.equal(post({ action: 'encrypted-write', expectedRevision: initial.revision, envelope }).error, 'conflict');
assert.equal(post({ action: 'encrypted-read' }).revision, saved.revision);
console.log('Apps Script encrypted protocol tests passed');
