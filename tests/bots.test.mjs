import { webcrypto } from 'node:crypto';
if (!globalThis.crypto?.subtle) globalThis.crypto = webcrypto;
import assert from 'node:assert/strict';
import { createCipherBot } from '../bots/cipherbot.mjs';
import { scriptedReply, shouldAutoReply } from '../src/bot-replies.js';

const BASE = process.env.CIPHER_TEST_URL || 'http://localhost:8799';
const PASS = 'demo-pass-phrase';
const results = [];
const ok = async (name, fn) => {
  try { await fn(); results.push([name, true]); console.log('PASS', name); }
  catch (e) { results.push([name, false]); console.log('FAIL', name, e.message); process.exitCode = 1; }
};
const hid = (s) => (s && s.length > 8 ? s.slice(0, 5) + '…' : '(none)'); // never print full keys

function b64u(bytes) {
  let s = ''; for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function token(p) { const b = crypto.getRandomValues(new Uint8Array(32)); return p + b64u(b); }
function roomId() {
  const a = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const b = crypto.getRandomValues(new Uint8Array(10));
  return [...b].map((x) => a[x % 36]).join('');
}

async function api(method, path, { token, body } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = 'Bearer ' + token;
  const r = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, data };
}

const room = roomId();
const owner = token('cso2.');
let keyA, keyB, idA, idB;

await ok('claim room', async () => {
  const r = await api('POST', `/api/room/${room}/claim`, { token: owner });
  assert.equal(r.status, 200, String(r.status));
  assert.equal(r.data.created, true);
});
await ok('claim replay by owner is ok', async () => {
  const r = await api('POST', `/api/room/${room}/claim`, { token: owner });
  assert.equal(r.status, 200);
  assert.equal(r.data.created, false);
});
await ok('foreign owner cannot claim', async () => {
  const r = await api('POST', `/api/room/${room}/claim`, { token: token('cso2.') });
  assert.equal(r.status, 403);
});
await ok('create two bot keys (shown once)', async () => {
  const a = await api('POST', `/api/room/${room}/bots`, { token: owner, body: { name: 'Alpha' } });
  const b = await api('POST', `/api/room/${room}/bots`, { token: owner, body: { name: 'Beta' } });
  assert.equal(a.status, 200, String(a.status));
  assert.equal(b.status, 200);
  assert.match(a.data.key, /^csb2\./);
  assert.match(b.data.key, /^csb2\./);
  assert.notEqual(a.data.key, b.data.key);
  keyA = a.data.key; keyB = b.data.key; idA = a.data.id; idB = b.data.id;
  const list = await api('GET', `/api/room/${room}/bots`, { token: owner });
  assert.equal(list.status, 200);
  assert.equal(list.data.bots.length, 2);
  assert.ok(!JSON.stringify(list.data).includes(keyA.slice(8)));
});
await ok('list without owner token is refused', async () => {
  const r = await api('GET', `/api/room/${room}/bots`);
  assert.equal(r.status, 401);
});

const gotA = [], gotB = [];
const alpha = createCipherBot({ baseUrl: BASE, room, botKey: keyA, passphrase: PASS, name: 'Alpha', pollMs: 400, onMessage: (m) => gotA.push(m) });
const beta = createCipherBot({ baseUrl: BASE, room, botKey: keyB, passphrase: PASS, name: 'Beta', pollMs: 400, onMessage: (m) => gotB.push(m) });

await ok('two bots join and exchange messages both ways', async () => {
  await alpha.start(); await beta.start();
  await alpha.send('HELLO FROM ALPHA');
  const t0 = Date.now();
  while (!gotB.some((m) => m.text === 'HELLO FROM ALPHA') && Date.now() - t0 < 8000) await new Promise((r) => setTimeout(r, 200));
  assert.ok(gotB.some((m) => m.text === 'HELLO FROM ALPHA' && m.bot === true && m.from === 'Alpha'), 'beta missed alpha');
  await beta.send('HELLO FROM BETA');
  const t1 = Date.now();
  while (!gotA.some((m) => m.text === 'HELLO FROM BETA') && Date.now() - t1 < 8000) await new Promise((r) => setTimeout(r, 200));
  assert.ok(gotA.some((m) => m.text === 'HELLO FROM BETA' && m.bot === true && m.from === 'Beta'), 'alpha missed beta');
  const st = await alpha.status();
  assert.ok(st.bots >= 2, 'expected 2 bots online, got ' + st.bots);
  assert.equal(st.people, 0);
});

await ok('bot without passphrase cannot read messages', async () => {
  const blind = createCipherBot({ baseUrl: BASE, room, botKey: keyB, passphrase: '', name: 'Beta', pollMs: 400 });
  // skip start join (already present); poll by using a fresh since via start
  // use poll after sending a new message
  await alpha.send('SECRET NOTE');
  // start() first poll skips backlog; send after start
  const seen = [];
  const other = createCipherBot({ baseUrl: BASE, room, botKey: keyA, passphrase: '', name: 'AlphaBlind', pollMs: 400, onMessage: (m) => seen.push(m) });
  // this uses keyA - same bot key two clients may share presence; ok for this test
  await other.start();
  await beta.send('NO PEEK');
  const t0 = Date.now();
  while (!seen.length && Date.now() - t0 < 8000) await new Promise((r) => setTimeout(r, 200));
  assert.ok(seen.length, 'blind bot received no ciphertext at all');
  assert.ok(seen.every((m) => m.error === 'no-passphrase' && !m.text), 'plaintext leaked to bot with no passphrase');
  other.stop();
  blind.stop();
});

await ok('revoked bot key is refused', async () => {
  const rev = await api('POST', `/api/room/${room}/bots/revoke`, { token: owner, body: { id: idB } });
  assert.equal(rev.status, 200);
  let threw = 0;
  try { await beta.ping(); } catch (e) { threw = e.status; }
  assert.equal(threw, 401);
  beta.stop();
  // alpha still works
  const st = await alpha.ping();
  assert.ok(st.bot);
});

await ok('wrong passphrase cannot decode', async () => {
  const got = [];
  const wrong = createCipherBot({ baseUrl: BASE, room, botKey: keyA, passphrase: 'wrong-pass', name: 'Alpha', pollMs: 400, onMessage: (m) => got.push(m) });
  // can't use same key easily with start skipping backlog — send then poll with a dedicated waiter
  await wrong.start();
  // need a second bot to send... Alpha key is still valid. Create a sender using alpha and have wrong receive...
  // both share keyA so sender's own messages may be received depending on device id (bot id).
  // Use hook: post via alpha, wrong's poll sees it (same bot id - it will still get msgs from the list, filter is not by own id in cipherbot).
  await alpha.send('ONLY WITH REAL PASS');
  const t0 = Date.now();
  while (!got.length && Date.now() - t0 < 8000) await new Promise((r) => setTimeout(r, 200));
  assert.ok(got.length, 'no message arrived');
  assert.ok(got.every((m) => m.error === "Can't open this code." && !m.text));
  wrong.stop();
});

await ok('auto-reply does not loop on bot messages', async () => {
  assert.equal(shouldAutoReply('Version', { bot: true }), false);
  assert.equal(shouldAutoReply('Version', { bot: false }), true);
  assert.equal(scriptedReply('Version').reply, '2.0');
  assert.equal(scriptedReply('xyz').reply, 'Paste code or tap Record?');
});

alpha.stop();
const failed = results.filter(([, o]) => !o).map(([n]) => n);
console.log('TOTAL', results.length, 'failed', failed.length, failed.length ? failed : '');
// do not print keys
void hid;
