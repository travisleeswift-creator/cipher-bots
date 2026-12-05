#!/usr/bin/env node
/**
 * Cipher Bots relay — join a team room with the pair link and the passphrase.
 * No one hands over a bot key. A key issued at self-join is stored locally
 * (chmod 600, one file per room) and is never printed. The passphrase is read
 * from the environment or a .env file, never from argv, and is never logged.
 *
 * The bot keeps a persistent display name (default "Cipher Bot") in
 * ~/.cipher-bots/identity.json and reuses it in every room it joins.
 *
 *   CIPHER_PAIR_LINK   invite link or 10-character room id (for a new join)
 *   CIPHER_PASSPHRASE  team passphrase
 *   CIPHER_BOT_NAME    optional; sets and saves the persistent name
 *   CIPHER_APP_URL     optional, default https://cipher-bots.travisleeswift.workers.dev
 *   CIPHER_ROOM        optional room id or alias, same as --room
 *
 *   node bots/relay.mjs join [--alias NAME] [--room ID]
 *   node bots/relay.mjs rooms
 *   node bots/relay.mjs status [--room ID_OR_ALIAS]
 *   node bots/relay.mjs listen [--room ID_OR_ALIAS] [--once]
 *   node bots/relay.mjs send [--room ID_OR_ALIAS] "TEXT"
 *   node bots/relay.mjs watch [--room ID_OR_ALIAS] [--once]
 */
import { webcrypto } from 'node:crypto';
if (!globalThis.crypto?.subtle) globalThis.crypto = webcrypto;
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCipherBot } from './cipherbot.mjs';
import { signJoinProof, CodeError } from '../src/core.js';

const DEFAULT_URL = 'https://cipher-bots.travisleeswift.workers.dev';
const DEFAULT_NAME = 'Cipher Bot';

const flags = { once: false, room: '', alias: '' };

function loadDotEnv(file) {
  if (!file || !fs.existsSync(file)) return;
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return; }
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 1) continue;
    const k = t.slice(0, i).trim().replace(/^export\s+/, '');
    let v = t.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[k] == null || process.env[k] === '') process.env[k] = v;
  }
}

function parseRoom(link) {
  const s = String(link || '').trim();
  if (!s) return '';
  const hash = /#(?:pair|room)=([a-z0-9]{10})/i.exec(s);
  if (hash) return hash[1].toLowerCase();
  const only = /^([a-z0-9]{10})$/i.exec(s);
  if (only) return only[1].toLowerCase();
  const any = /(?:^|[/=])([a-z0-9]{10})(?:$|[#/?&\s])/i.exec(s);
  return any ? any[1].toLowerCase() : '';
}

function keyDir() {
  return process.env.CIPHER_KEY_DIR || path.join(os.homedir(), '.cipher-bots');
}
function identityPath() { return path.join(keyDir(), 'identity.json'); }
function roomsIndexPath() { return path.join(keyDir(), 'rooms.json'); }
function roomKeyPath(room) {
  return path.join(keyDir(), room + '.json');
}
function keyPath(room) {
  if (process.env.CIPHER_KEY_FILE) return path.resolve(process.env.CIPHER_KEY_FILE);
  return roomKeyPath(room);
}
function inboxPath(room) {
  if (process.env.CIPHER_INBOX) return path.resolve(process.env.CIPHER_INBOX);
  return path.join(path.dirname(keyPath(room)), room + '.inbox');
}

function safeWrite(file, obj, mode = 0o600) {
  fs.mkdirSync(path.dirname(file), { mode: 0o700, recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), { mode });
  fs.renameSync(tmp, file);
  try { fs.chmodSync(file, mode); } catch { /* best effort */ }
}

function readJson(file) {
  if (!fs.existsSync(file)) return null;
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function readIdentity() {
  const rec = readJson(identityPath());
  const name = rec && typeof rec.name === 'string' ? rec.name.trim().slice(0, 24) : '';
  return { name: name || DEFAULT_NAME };
}

function writeIdentity(name) {
  const n = String(name || DEFAULT_NAME).trim().slice(0, 24) || DEFAULT_NAME;
  safeWrite(identityPath(), { name: n }, 0o600);
  return n;
}

function persistentName() {
  const fromEnv = String(process.env.CIPHER_BOT_NAME || '').trim().slice(0, 24);
  if (fromEnv) return writeIdentity(fromEnv);
  return readIdentity().name || DEFAULT_NAME;
}

function readRoomsIndex() {
  const rec = readJson(roomsIndexPath());
  return (rec && rec.rooms && typeof rec.rooms === 'object') ? rec.rooms : {};
}

function writeRoomsIndex(rooms) {
  // Never store keys or passphrases in the index.
  const out = {};
  for (const [id, r] of Object.entries(rooms || {})) {
    if (!/^[a-z0-9]{10}$/.test(id)) continue;
    out[id] = { alias: r.alias || '', name: r.name || '', url: r.url || '', joined: r.joined || 0 };
  }
  safeWrite(roomsIndexPath(), { rooms: out }, 0o600);
}

function updateRoomsIndex(room, patch) {
  const rooms = readRoomsIndex();
  const prev = rooms[room] || {};
  rooms[room] = {
    alias: patch.alias != null ? patch.alias : (prev.alias || ''),
    name: patch.name != null ? patch.name : (prev.name || ''),
    url: patch.url != null ? patch.url : (prev.url || ''),
    joined: patch.joined != null ? patch.joined : (prev.joined || Date.now()),
  };
  writeRoomsIndex(rooms);
}

function listJoinedRooms() {
  const rooms = readRoomsIndex();
  const dir = keyDir();
  if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.json') || f === 'identity.json' || f === 'rooms.json') continue;
      const id = f.slice(0, -5);
      if (!/^[a-z0-9]{10}$/.test(id)) continue;
      const rec = readJson(roomKeyPath(id));
      if (!rec || !rec.key) continue;
      if (!rooms[id]) rooms[id] = { alias: rec.alias || '', name: rec.name || '', url: rec.url || '', joined: rec.joined || 0 };
      else {
        if (!rooms[id].alias && rec.alias) rooms[id].alias = rec.alias;
        if (!rooms[id].name && rec.name) rooms[id].name = rec.name;
        if (!rooms[id].url && rec.url) rooms[id].url = rec.url;
      }
    }
  }
  return rooms;
}

function resolveAlias(spec) {
  const s = String(spec || '').trim();
  if (!s) return '';
  if (/^[a-z0-9]{10}$/i.test(s)) return s.toLowerCase();
  const rooms = listJoinedRooms();
  const lower = s.toLowerCase();
  const hits = Object.entries(rooms).filter(([, r]) => (r.alias || '').toLowerCase() === lower);
  if (hits.length === 1) return hits[0][0];
  if (hits.length > 1) die(`Alias "${s}" matches more than one room. Use the 10-character room id.`);
  return '';
}

function readKeyFile(room) {
  const p = keyPath(room);
  if (!fs.existsSync(p)) return null;
  const rec = readJson(p);
  if (!rec || !rec.key) return null;
  return rec;
}

function writeKeyFile(room, rec) {
  writeKeyFileRaw(keyPath(room), rec);
  updateRoomsIndex(room, { alias: rec.alias || '', name: rec.name || '', url: rec.url || '', joined: rec.joined || Date.now() });
}

function writeKeyFileRaw(p, rec) {
  safeWrite(p, rec, 0o600);
}

function die(msg, code = 1) {
  console.error(msg);
  process.exit(code);
}

function usage() {
  return `Cipher Bots relay
Set CIPHER_PAIR_LINK and CIPHER_PASSPHRASE (environment or a .env file) when joining a room.
Do not put the passphrase on the command line. The display name defaults to "Cipher Bot"
and is reused in every room (saved in ~/.cipher-bots/identity.json).

  node bots/relay.mjs join [--alias NAME]
  node bots/relay.mjs rooms
  node bots/relay.mjs status [--room ID_OR_ALIAS]
  node bots/relay.mjs listen [--room ID_OR_ALIAS] [--once]
  node bots/relay.mjs send [--room ID_OR_ALIAS] "TEXT"
  node bots/relay.mjs watch [--room ID_OR_ALIAS] [--once]
`;
}

async function apiJson(url, opt = {}) {
  const r = await fetch(url, opt);
  const text = await r.text();
  let data; try { data = text ? JSON.parse(text) : {}; } catch { data = { error: 'bad response' }; }
  return { status: r.status, data };
}

async function selfJoin({ base, room, pass, name }) {
  const headers = { 'content-type': 'application/json' };
  const ch = await apiJson(`${base}/api/room/${room}/self-join`, { method: 'POST', headers, body: JSON.stringify({ step: 'challenge' }) });
  if (ch.status === 409) die(ch.data.error || 'Relay join is not enabled yet. Ask the room owner to open Cipher Bots once.');
  if (ch.status !== 200 || !ch.data.nonce || !ch.data.wrapped) die('Could not start relay join.');
  let signature;
  try {
    signature = await signJoinProof(ch.data.wrapped, pass, room, ch.data.nonce, name);
  } catch (e) {
    if (e instanceof CodeError || /Can't open/.test(String(e && e.message))) die('Wrong passphrase. The relay did not join.');
    die('Could not prove the passphrase.');
  }
  const joined = await apiJson(`${base}/api/room/${room}/self-join`, {
    method: 'POST', headers, body: JSON.stringify({ step: 'join', nonce: ch.data.nonce, signature, name }),
  });
  if (joined.status === 403 || joined.status === 401) die('Wrong passphrase or join was refused. The relay did not join.');
  if (joined.status !== 200 || !joined.data.key) die(joined.data.error || 'Relay join failed.');
  return { id: joined.data.id, name: joined.data.name || name, key: joined.data.key };
}

function loadEnvFiles() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(here, '..');
  loadDotEnv(path.join(process.cwd(), '.env'));
  loadDotEnv(path.join(root, '.env'));
  loadDotEnv(path.join(keyDir(), '.env'));
  if (process.env.CIPHER_KEY_FILE) loadDotEnv(path.join(path.dirname(path.resolve(process.env.CIPHER_KEY_FILE)), '.env'));
}

function fmtTime(ts) {
  const d = new Date(Number(ts) || Date.now());
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(d);
  const g = (t) => (parts.find((p) => p.type === t) || {}).value || '';
  return `${g('year')}-${g('month')}-${g('day')} ${g('hour')}:${g('minute')}:${g('second')} Europe/London`;
}

// People show as their display name. Other bots (and this bot) get a BOT label.
function formatMsg(m) {
  const who = String(m.from || '').trim() || (m.bot ? 'CipherBot' : 'someone');
  const label = m.bot ? `BOT ${who}` : who;
  if (m.error || !m.text) return `${fmtTime(m.ts)}  ${label}  (couldn't decode)`;
  return `${fmtTime(m.ts)}  ${label}  ${m.text}`;
}

function pickRoom() {
  const fromFlag = flags.room || process.env.CIPHER_ROOM || '';
  const fromLink = parseRoom(process.env.CIPHER_PAIR_LINK || '');
  if (fromFlag) {
    const id = parseRoom(fromFlag) || resolveAlias(fromFlag);
    if (!id) die(`Unknown room or alias "${fromFlag}". Run: node bots/relay.mjs rooms`);
    return { room: id, fromLink: fromLink === id };
  }
  if (fromLink) return { room: fromLink, fromLink: true };
  const joined = Object.keys(listJoinedRooms());
  if (joined.length === 1) return { room: joined[0], fromLink: false };
  if (joined.length > 1) die('Several rooms are joined. Pass --room <id or alias>, or run: node bots/relay.mjs rooms');
  return { room: '', fromLink: false };
}

async function ensureSession({ needPass = true, allowJoin = true } = {}) {
  loadEnvFiles();
  const name = persistentName();
  const base = String(process.env.CIPHER_APP_URL || DEFAULT_URL).replace(/\/+$/, '');
  const picked = pickRoom();
  const room = picked.room;
  if (!room) die('Set CIPHER_PAIR_LINK to your invite link (or the 10-character room id), or pass --room after joining.');
  const pass = process.env.CIPHER_PASSPHRASE || '';

  let rec = readKeyFile(room);
  if ((!rec || rec.room !== room || !rec.key) && allowJoin) {
    if (!needPass || !pass || pass.length < 4) die('Set CIPHER_PASSPHRASE to the team passphrase (at least 4 characters). Do not put it on the command line.');
    const got = await selfJoin({ base, room, pass, name });
    rec = { room, url: base, id: got.id, name: got.name, key: got.key, since: 0, alias: flags.alias || '', joined: Date.now() };
    writeKeyFile(room, rec);
  }
  if (!rec || !rec.key) die('This room has not been joined yet. Set CIPHER_PAIR_LINK and CIPHER_PASSPHRASE, then run join.');
  if (flags.alias && rec.alias !== flags.alias) {
    rec.alias = flags.alias;
    writeKeyFile(room, rec);
  }

  const bot = createCipherBot({
    baseUrl: rec.url || base,
    room,
    botKey: rec.key,
    passphrase: pass || process.env.CIPHER_PASSPHRASE || '',
    name: rec.name || name,
    pollMs: 3000,
    autoReply: false,
    since: rec.since > 0 ? rec.since : (Date.now() - 30000),
  });
  return { bot, rec, room, base: rec.url || base, pass, name: rec.name || name };
}

function rememberSince(room, rec, since) {
  rec.since = since;
  writeKeyFile(room, rec);
}

async function cmdJoin() {
  const { rec, room, name } = await ensureSession({ needPass: true, allowJoin: true });
  const alias = rec.alias ? ` (alias: ${rec.alias})` : '';
  console.log(`Joined room ${room}${alias} as ${name}.`);
}

async function cmdRooms() {
  loadEnvFiles();
  const rooms = listJoinedRooms();
  const ids = Object.keys(rooms);
  if (!ids.length) {
    console.log('No rooms joined yet.');
    return;
  }
  const me = persistentName();
  console.log(`Identity: ${me}`);
  for (const id of ids.sort()) {
    const r = rooms[id];
    const alias = r.alias ? `  alias ${r.alias}` : '';
    const nm = r.name ? `  as ${r.name}` : '';
    console.log(`${id}${alias}${nm}${r.url ? '  ' + r.url : ''}`);
  }
}

async function cmdStatus() {
  const { bot, rec, room, name } = await ensureSession();
  let st;
  try { st = await bot.join(); }
  catch (e) {
    if (e.status === 401) die('This relay was revoked in Settings. Remove its saved key file and it can try to join again if you still have the passphrase.');
    die('Could not reach the room.');
  }
  console.log(`Room: ${room}${rec.alias ? '  alias ' + rec.alias : ''}`);
  console.log(`Bot name: ${name}`);
  console.log(`Online: ${st.people ?? 0} people, ${st.bots ?? 0} bots (total ${st.online ?? 0})`);
  const members = st.members || [];
  if (members.length) {
    const line = members.map((m) => (m.bot ? 'BOT ' : '') + (m.name || 'someone')).join(', ');
    console.log(`Members: ${line}`);
  }
  if (rec.id) console.log(`Bot id: ${rec.id}`);
}

async function cmdSend(text) {
  const msg = String(text || '').trim();
  if (!msg) die('Usage: node bots/relay.mjs send [--room ID_OR_ALIAS] "TEXT"');
  const { bot, rec, room } = await ensureSession();
  try {
    await bot.join();
    const r = await bot.send(msg);
    console.log(`Sent as ${rec.name || 'Cipher Bot'} in room ${room}. ts=${r.ts || ''}`);
    if (r.ts) rememberSince(rec.room, rec, Math.max(rec.since || 0, r.ts));
  } catch (e) {
    if (e.status === 401) die('This relay was revoked in Settings.');
    die(e.message && !/pass/i.test(e.message) ? e.message : 'Send failed.');
  }
}

function onDecoded(m, { inbox, print } = {}) {
  const line = formatMsg(m);
  if (print !== false) console.log(line);
  if (inbox) {
    fs.mkdirSync(path.dirname(inbox), { recursive: true, mode: 0o700 });
    fs.appendFileSync(inbox, line + '\n', { mode: 0o600 });
  }
}

async function cmdListen({ once = false, watch = false } = {}) {
  const { bot, rec, room } = await ensureSession();
  const inbox = watch ? inboxPath(room) : '';
  try { await bot.start(); }
  catch (e) {
    if (e.status === 401) die('This relay was revoked in Settings.');
    die('Could not join the room.');
  }
  const pending = bot.inbox();
  for (const m of pending) {
    onDecoded(m, { inbox, print: true });
    rec.since = Math.max(rec.since || 0, m.ts || 0);
  }
  if (pending.length) rememberSince(room, rec, rec.since);

  if (once) {
    bot.stop();
    if (!pending.length) console.log('No new messages.');
    return;
  }

  if (watch) console.log(`Watching room ${room}. New messages are also appended to ${inbox}`);
  else console.log(`Listening for new messages in room ${room}. Ctrl+C to stop.`);

  bot.onMessage((m) => {
    onDecoded(m, { inbox, print: true });
    rec.since = Math.max(rec.since || 0, m.ts || 0);
    rememberSince(room, rec, rec.since);
  });
  bot.onEvent((ev) => {
    if (ev && ev.type === 'revoked') {
      console.error('This relay was revoked in Settings.');
      process.exit(1);
    }
  });
  const stop = () => { try { bot.stop(); } catch {} process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  await new Promise(() => {});
}

function parseArgv(argv) {
  const out = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--once') flags.once = true;
    else if (a === '--help' || a === '-h') out.push(a);
    else if (a === '--room' || a === '--alias' || a === '--name') {
      const v = argv[i + 1];
      if (!v || v.startsWith('--')) die(`Missing value for ${a}`);
      i++;
      if (a === '--room') flags.room = v;
      else if (a === '--alias') flags.alias = String(v).trim().slice(0, 24);
      else if (a === '--name') {
        // Persistent identity only; never used for a passphrase.
        process.env.CIPHER_BOT_NAME = String(v).trim().slice(0, 24);
      }
    } else if (a.startsWith('--room=')) flags.room = a.slice(7);
    else if (a.startsWith('--alias=')) flags.alias = a.slice(8).trim().slice(0, 24);
    else out.push(a);
  }
  return out;
}

const args = parseArgv(process.argv.slice(2));
const cmd = (args[0] || '').toLowerCase();

if (!cmd || cmd === 'help' || args.includes('--help') || args.includes('-h')) {
  process.stdout.write(usage());
  process.exit(cmd ? 0 : 1);
}

if (cmd === 'join') await cmdJoin();
else if (cmd === 'rooms') await cmdRooms();
else if (cmd === 'status') await cmdStatus();
else if (cmd === 'listen') await cmdListen({ once: flags.once, watch: false });
else if (cmd === 'watch') await cmdListen({ once: flags.once, watch: true });
else if (cmd === 'send') await cmdSend(args.slice(1).join(' '));
else die('Unknown command. Use join, rooms, status, listen, send, or watch.\n' + usage());
