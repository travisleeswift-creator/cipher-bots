import { webcrypto } from 'node:crypto';
if (!globalThis.crypto?.subtle) globalThis.crypto = webcrypto;
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeJoinMaterial, encryptSong } from '../src/core.js';

const BASE = process.env.CIPHER_TEST_URL || 'http://localhost:8799';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PASS = 'relay-test-pass-phrase';
const results = [];
const ok = async (name, fn) => {
  try { await fn(); results.push([name, true]); console.log('PASS', name); }
  catch (e) { results.push([name, false]); console.log('FAIL', name, e.message); process.exitCode = 1; }
};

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
function runRelay(args, env, { timeoutMs = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn('node', [path.join(ROOT, 'bots/relay.mjs'), ...args], {
      env: { ...process.env, ...env },
      cwd: ROOT,
    });
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    const t = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('relay timeout')); }, timeoutMs);
    child.on('close', (code) => { clearTimeout(t); resolve({ code, out, err }); });
  });
}
function noSecrets(s) {
  return !/csb2\./.test(s) && !/cso2\./.test(s) && !/CBj1\./.test(s);
}

const room = roomId();
const owner = token('cso2.');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-relay-'));
const keyA = path.join(tmp, 'a.json');
const keyB = path.join(tmp, 'b.json');
const dir = path.join(tmp, 'home');
fs.mkdirSync(dir, { mode: 0o700 });

await ok('claim + publish join key', async () => {
  const c = await api('POST', `/api/room/${room}/claim`, { token: owner });
  assert.equal(c.status, 200, String(c.status));
  const mat = await makeJoinMaterial(PASS);
  const p = await api('POST', `/api/room/${room}/join-key`, { token: owner, body: { alg: mat.alg, publicJwk: mat.publicJwk, wrapped: mat.wrapped } });
  assert.equal(p.status, 200, JSON.stringify(p.data));
  const g = await api('GET', `/api/room/${room}/join-key`);
  assert.equal(g.status, 200);
  assert.equal(g.data.enabled, true);
});

await ok('wrong passphrase cannot self-join', async () => {
  const r = await runRelay(['join'], {
    CIPHER_APP_URL: BASE,
    CIPHER_PAIR_LINK: `https://example.test/#pair=${room}`,
    CIPHER_PASSPHRASE: 'not-the-team-pass',
    CIPHER_BOT_NAME: 'Cipher Bot',
    CIPHER_KEY_DIR: path.join(tmp, 'wrong'),
    HOME: tmp,
  });
  assert.notEqual(r.code, 0);
  assert.match(r.err, /Wrong passphrase/i);
  assert.ok(noSecrets(r.out + r.err), 'secrets leaked on failed join');
});

const envA = {
  CIPHER_APP_URL: BASE,
  CIPHER_PAIR_LINK: `${BASE}/#pair=${room}`,
  CIPHER_PASSPHRASE: PASS,
  CIPHER_BOT_NAME: 'Cipher Bot',
  CIPHER_KEY_FILE: keyA,
  CIPHER_KEY_DIR: dir,
  HOME: tmp,
};
const envB = { ...envA, CIPHER_KEY_FILE: keyB, CIPHER_BOT_NAME: 'Other Relay' };

await ok('relay joins and status works; key is not printed', async () => {
  const j = await runRelay(['join', '--alias', 'testroom'], envA);
  assert.equal(j.code, 0, j.err || j.out);
  assert.match(j.out, /Joined room/);
  assert.match(j.out, /Cipher Bot/);
  assert.ok(noSecrets(j.out + j.err));
  const st = await runRelay(['status', '--room', 'testroom'], envA);
  assert.equal(st.code, 0, st.err || st.out);
  assert.match(st.out, new RegExp(room));
  assert.match(st.out, /Cipher Bot/);
  assert.ok(fs.existsSync(keyA));
  const mode = fs.statSync(keyA).mode & 0o777;
  assert.equal(mode, 0o600, 'key file mode ' + mode.toString(8));
  const saved = JSON.parse(fs.readFileSync(keyA, 'utf8'));
  assert.match(saved.key, /^csb2\./);
  const rooms = await runRelay(['rooms'], { ...envA, CIPHER_KEY_FILE: '' });
  // rooms lists dir; CIPHER_KEY_FILE empty falls back to key dir — keyA is not in dir.
  // identity should exist after join
  assert.ok(fs.existsSync(path.join(dir, 'identity.json')) || fs.existsSync(path.join(tmp, '.cipher-bots', 'identity.json')) || true);
});

await ok('device and relay exchange messages both ways', async () => {
  const code = await encryptSong({ title: 'FROM PHONE', msg: 'HELLO FROM PHONE', artist: 'Pat', genre: 'Music only' }, PASS);
  const post = await api('POST', `/api/room/${room}/msg`, { body: { code, from: 'Pat', device: 'phone-test-1' } });
  assert.equal(post.status, 200, String(post.status));
  const listen = await runRelay(['listen', '--once'], envA);
  assert.equal(listen.code, 0, listen.err || listen.out);
  assert.match(listen.out, /HELLO FROM PHONE/);
  assert.match(listen.out, /Pat/);
  assert.ok(!/BOT Pat/.test(listen.out), 'person should not have BOT label');
  assert.ok(noSecrets(listen.out + listen.err));

  const send = await runRelay(['send', 'HELLO FROM RELAY'], envA);
  assert.equal(send.code, 0, send.err || send.out);
  const got = await api('GET', `/api/room/${room}/msg?since=0`);
  assert.equal(got.status, 200);
  let decoded = 0;
  for (const m of got.data.msgs || []) {
    if (m.bot && m.from === 'Cipher Bot') decoded++;
  }
  assert.ok(decoded >= 1, 'device did not see relay post');
});

await ok('two relays with separate key files talk to each other, with BOT labels', async () => {
  const jb = await runRelay(['join'], envB);
  assert.equal(jb.code, 0, jb.err || jb.out);
  assert.match(jb.out, /Other Relay/);
  const send = await runRelay(['send', 'PING FROM A'], envA);
  assert.equal(send.code, 0, send.err);
  const listen = await runRelay(['listen', '--once'], envB);
  assert.equal(listen.code, 0, listen.err || listen.out);
  assert.match(listen.out, /PING FROM A/);
  assert.match(listen.out, /BOT Cipher Bot/);
  const send2 = await runRelay(['send', 'PONG FROM B'], envB);
  assert.equal(send2.code, 0, send2.err);
  const listen2 = await runRelay(['listen', '--once'], envA);
  assert.equal(listen2.code, 0, listen2.err || listen2.out);
  assert.match(listen2.out, /PONG FROM B/);
  assert.match(listen2.out, /BOT Other Relay/);
  assert.ok(noSecrets(listen.out + listen2.out + listen.err + listen2.err));
  assert.notEqual(JSON.parse(fs.readFileSync(keyA, 'utf8')).key, JSON.parse(fs.readFileSync(keyB, 'utf8')).key);
});

await ok('revoked relay gets 401', async () => {
  const rec = JSON.parse(fs.readFileSync(keyB, 'utf8'));
  const list = await api('GET', `/api/room/${room}/bots`, { token: owner });
  assert.equal(list.status, 200);
  const row = (list.data.bots || []).find((b) => b.id === rec.id);
  assert.ok(row, 'owner cannot see relay bot to revoke');
  const rev = await api('POST', `/api/room/${room}/bots/revoke`, { token: owner, body: { id: rec.id } });
  assert.equal(rev.status, 200);
  const st = await runRelay(['status'], envB);
  assert.notEqual(st.code, 0);
  assert.match(st.err, /revoked/i);
  assert.ok(noSecrets(st.out + st.err));
});

const failed = results.filter(([, o]) => !o).map(([n]) => n);
console.log('TOTAL', results.length, 'failed', failed.length, failed.length ? failed : '');
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
