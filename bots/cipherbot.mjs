/**
 * CipherBot — reference client for CipherSync V.2 rooms.
 * Works in Node 18+ and in the browser (skip the CLI / hook-server parts).
 * The server only ever sees GTv2 ciphertext. The passphrase never leaves this process.
 */
import { encryptSong, decryptCode, CodeError, extractCode, isForeignCode, normalizeMessage } from '../src/core.js';
import { scriptedReply, shouldAutoReply } from '../src/bot-replies.js';

export { scriptedReply, shouldAutoReply };

/**
 * @param {object} opts
 * @param {string} opts.baseUrl  e.g. https://gt-cipher-v2-preview.travisleeswift.workers.dev
 * @param {string} opts.room     10-character room id
 * @param {string} opts.botKey   shown once when the room owner created the bot (csb2.…); never logged
 * @param {string} opts.passphrase  team passphrase; never sent to the server
 * @param {string} [opts.name]
 * @param {number} [opts.pollMs=3000]
 * @param {(msg: object) => (void|Promise<void>)} [opts.onMessage]
 * @param {(evt: object) => void} [opts.onEvent]  never includes keys
 */
export function createCipherBot(opts) {
  const base = String(opts.baseUrl || '').replace(/\/+$/, '');
  const room = String(opts.room || '').toLowerCase();
  const key = String(opts.botKey || '');
  const pass = String(opts.passphrase || '');
  const name = String(opts.name || 'CipherBot').slice(0, 24);
  const pollMs = opts.pollMs || 3000;
  const autoReply = opts.autoReply !== false;
  if (!/^[a-z0-9]{10}$/.test(room)) throw new Error('Room id must be 10 letters and digits.');
  if (!key) throw new Error('Bot key required.');

  const listeners = [];
  if (opts.onMessage) listeners.push(opts.onMessage);
  const emit = (fn, ev) => { try { fn && fn(ev); } catch {} };
  const event = (ev) => emit(opts.onEvent, ev);

  let since = Number(opts.since) || 0, timer = null, running = false, inbox = [];
  const hangmanBag = { game: null };
  const headers = () => ({ authorization: 'Bearer ' + key, 'content-type': 'application/json' });

  async function api(method, path, body) {
    const url = `${base}/api/room/${room}/bot/${path}`;
    const r = await fetch(url, { method, headers: headers(), body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let data; try { data = text ? JSON.parse(text) : {}; } catch { data = { error: 'bad response' }; }
    if (r.status === 401) { const err = new Error('unauthorized'); err.status = 401; throw err; }
    if (!r.ok) { const err = new Error(data.error || ('http ' + r.status)); err.status = r.status; throw err; }
    return data;
  }

  async function join() { return api('POST', 'join', { name }); }
  async function ping() { return api('POST', 'ping', { name }); }
  async function status() { return api('GET', 'status'); }

  async function send(text, { to = 'all', title } = {}) {
    const msg = normalizeMessage(String(text || ''));
    if (!pass) throw new Error('Passphrase required to send.');
    if (!msg) throw new Error('Nothing to send.');
    const song = { title: (title || (name + ' message')).slice(0, 60), msg, artist: name, genre: 'Bot' };
    const code = await encryptSong(song, pass);
    const r = await api('POST', 'msg', { code, to, ts: Date.now() });
    event({ type: 'sent', to, ts: r.ts });
    return r;
  }

  async function pollOnce() {
    const r = await api('GET', 'msg?since=' + since);
    if (!since) { since = r.now; return []; }
    const out = [];
    for (const m of r.msgs) {
      since = Math.max(since, m.ts);
      let decoded = null, error = null;
      try {
        if (isForeignCode(m.code) || !extractCode(m.code).startsWith('GTv2.')) error = "Can't open this code.";
        else if (!pass) error = 'no-passphrase';
        else decoded = await decryptCode(m.code, pass);
      } catch (e) {
        error = (e instanceof CodeError || /Can't open/.test(String(e))) ? "Can't open this code." : 'decrypt-failed';
      }
      const rec = { ts: m.ts, from: m.from, to: m.to, bot: !!m.bot, decoded, error, text: decoded ? (decoded.msg || decoded.title) : null };
      inbox.push(rec); inbox = inbox.slice(-50);
      out.push(rec);
      for (const fn of listeners) await fn(rec);
      if (autoReply && !error && decoded && shouldAutoReply(decoded.msg || decoded.title || '', { bot: !!m.bot })) {
        const st = await status().catch(() => ({}));
        const { reply } = scriptedReply(decoded.msg || decoded.title || '', { ...st, name, hangman: hangmanBag });
        try { await send(reply, { title: 'CipherBot reply' }); } catch { event({ type: 'reply-failed' }); }
      }
    }
    return out;
  }

  async function start() {
    if (running) return;
    running = true;
    const j = await join();
    event({ type: 'joined', people: j.people, bots: j.bots });
    let lastPing = Date.now();
    await pollOnce();
    const loop = async () => {
      if (!running) return;
      try {
        if (Date.now() - lastPing >= 60000) { await ping(); lastPing = Date.now(); }
        await pollOnce();
      } catch (e) {
        event({ type: 'poll-error', status: e.status || 0 });
        if (e.status === 401) { running = false; event({ type: 'revoked' }); return; }
      }
      timer = setTimeout(loop, pollMs);
    };
    timer = setTimeout(loop, pollMs);
    return j;
  }

  function stop() { running = false; if (timer) clearTimeout(timer); timer = null; }

  return {
    start, stop, send, join, ping, status, pollOnce,
    onMessage(fn) { listeners.push(fn); return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }; },
    onEvent(fn) { const prev = opts.onEvent; opts.onEvent = (ev) => { try { prev && prev(ev); } catch {} try { fn && fn(ev); } catch {} }; },
    inbox: () => inbox.slice(),
    since: () => since,
    hook: {
      send: (text, opt) => send(text, opt),
      onMessage: (fn) => { listeners.push(fn); },
      inbox: () => inbox.slice(),
    },
  };
}
