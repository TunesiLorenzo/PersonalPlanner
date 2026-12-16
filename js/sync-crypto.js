// Versioned encrypted snapshot format. The passphrase and key never leave the device.
// This module is deliberately separate from sync until the server protocol supports
// atomic updates and can reject older plaintext clients.
const VERSION = 1;
const ITERATIONS = 600000;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const aad = encoder.encode('personal-planner:encrypted-snapshot:v1');

const encode = (bytes) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''));
function decode(text, expectedLength) {
  if (typeof text !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(text)) throw new Error('Invalid encrypted snapshot');
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  if (expectedLength != null && bytes.length !== expectedLength) throw new Error('Invalid encrypted snapshot');
  return bytes;
}

async function deriveKey(passphrase, salt) {
  if (typeof passphrase !== 'string' || !passphrase) throw new Error('Enter your encryption passphrase');
  if (!globalThis.crypto?.subtle) throw new Error('Encryption requires a secure browser connection');
  const material = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encryptSnapshot(doc, passphrase) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('Invalid planner document');
  if (!globalThis.crypto?.subtle) throw new Error('Encryption requires a secure browser connection');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, encoder.encode(JSON.stringify(doc)));
  return { version: VERSION, salt: encode(salt), iv: encode(iv), ciphertext: encode(new Uint8Array(ciphertext)) };
}

export async function decryptSnapshot(envelope, passphrase) {
  if (!envelope || envelope.version !== VERSION) throw new Error('Unsupported encrypted snapshot');
  const salt = decode(envelope.salt, 16), iv = decode(envelope.iv, 12), ciphertext = decode(envelope.ciphertext);
  if (ciphertext.length < 16) throw new Error('Invalid encrypted snapshot');
  const key = await deriveKey(passphrase, salt);
  let plaintext;
  try { plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, ciphertext); }
  catch { throw new Error('Wrong passphrase or damaged encrypted data'); }
  try {
    const doc = JSON.parse(decoder.decode(plaintext));
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error();
    return doc;
  } catch { throw new Error('Invalid encrypted planner document'); }
}
