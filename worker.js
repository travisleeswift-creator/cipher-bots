// CipherSync V.2 room + bot back end. Stores ciphertext only. Never stores passphrases or raw bot keys.
import { verifyJoinProof } from './src/core.js';

const ROOM_RE = /^[a-z0-9]{10}$/;
const MAX_CODE = 8192, KEEP = 20, LIMIT = 30, MAX_BOTS = 8, MAX_WRAP = 4096;
const ONLINE_PERSON_MS = 30000, ONLINE_BOT_MS = 90000;
const WRITE_PERSON = 20000, WRITE_BOT = 60000;
const hits = new Map();
const roomsKV = (env) => env.CIPHER_BOTS_ROOMS || env.GT_V2_ROOMS;

const json = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors(extra.origin), ...extra.headers },
});
function cors() {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'Authorization, Content-Type',
    'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
  };
}
function limited(dev) {
  const now = Date.now(); const h = hits.get(dev);
  if (!h || now - h[0] > 60000) { hits.set(dev, [now, 1]); if (hits.size > 5000) hits.clear(); return false; }
  return ++h[1] > LIMIT;
}
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').slice(0, n);
const bearer = (req) => {
  const a = req.headers.get('authorization') || '';
  return a.replace(/^Bearer\s+/i, '').trim();
};
async function sha256(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || !a.length) return false;
  let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}
const isOwnerTok = (t) => /^cso2\.[A-Za-z0-9_-]{32,}$/.test(t);
const isBotTok = (t) => /^csb2\.[A-Za-z0-9_-]{32,}$/.test(t);
const bytesToB64 = (u) => {
  let s = ''; for (const x of u) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
function cleanPub(jwk) {
  if (!jwk || jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.x || !jwk.y || jwk.d) return null;
  if (typeof jwk.x !== 'string' || typeof jwk.y !== 'string') return null;
  if (jwk.x.length > 128 || jwk.y.length > 128) return null;
  return { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y };
}

async function loadMeta(env, room) { return (await roomsKV(env).get('b:' + room, 'json')) || { ownerHash: '', bots: [] }; }
async function saveMeta(env, room, meta) {
  await roomsKV(env).put('b:' + room, JSON.stringify({
    ownerHash: meta.ownerHash,
    bots: meta.bots,
    joinPub: meta.joinPub || null,
    joinWrapped: meta.joinWrapped || null,
    joinAlg: meta.joinAlg || null,
  }), { expirationTtl: 30 * 86400 });
}
async function requireOwner(req, env, room) {
  const tok = bearer(req);
  if (!isOwnerTok(tok)) return null;
  const meta = await loadMeta(env, room);
  if (!meta.ownerHash) return null;
  const h = await sha256(tok);
  return same(h, meta.ownerHash) ? meta : null;
}
async function requireBot(req, env, room) {
  const tok = bearer(req);
  if (!isBotTok(tok)) return null;
  const meta = await loadMeta(env, room);
  const h = await sha256(tok);
  const bot = (meta.bots || []).find((b) => same(b.hash, h));
  return bot ? { bot, meta } : null;
}
function presenceCounts(doc, now) {
  const members = [];
  for (const v of Object.values(doc || {})) {
    const window = v.bot ? ONLINE_BOT_MS : ONLINE_PERSON_MS;
    if (now - v.t <= window) members.push({ name: v.n || '', bot: !!v.bot });
  }
  const people = members.filter((m) => !m.bot).length;
  const bots = members.filter((m) => m.bot).length;
  return {
    online: people + bots,
    people,
    bots,
    members: members.slice(0, 16),
    names: members.map((m) => m.name).filter(Boolean).slice(0, 16),
  };
}
async function issueBot(meta, name) {
  if ((meta.bots || []).length >= MAX_BOTS) return { error: 'bot limit reached', status: 400 };
  const raw = new Uint8Array(32); crypto.getRandomValues(raw);
  const key = 'csb2.' + bytesToB64(raw);
  const id = bytesToB64(raw.slice(0, 6)).replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 10) || 'bot' + Date.now().toString(36).slice(-6);
  const rec = { id, name, hash: await sha256(key), created: Date.now() };
  meta.bots = meta.bots || [];
  meta.bots.push(rec);
  return { rec, key };
}

function parseApi(pathname) {
  const p = pathname.split('/').filter(Boolean);
  if (p[0] !== 'api' || p[1] !== 'room' || !p[2]) return null;
  return { room: p[2], route: p[3] || '', sub: p[4] || '' };
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS' && url.pathname.startsWith('/api/')) return new Response(null, { status: 204, headers: cors() });
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);

    const parsed = parseApi(url.pathname);
    if (!parsed) return json({ error: 'not found' }, 404);
    const { room, route, sub } = parsed;
    if (!ROOM_RE.test(room)) return json({ error: 'bad room' }, 400);

    let body = {};
    if (req.method === 'POST' || req.method === 'DELETE') {
      try {
        const t = await req.text();
        if (t.length > MAX_CODE + 1024) return json({ error: 'too large' }, 413);
        body = t ? JSON.parse(t) : {};
      } catch { return json({ error: 'bad json' }, 400); }
    }

    // ---- owner: claim room
    if (route === 'claim' && req.method === 'POST') {
      const tok = bearer(req);
      if (!isOwnerTok(tok)) return json({ error: 'unauthorized' }, 401);
      if (limited(room + ':claim')) return json({ error: 'rate limit: 30 requests a minute' }, 429);
      const meta = await loadMeta(env, room);
      const h = await sha256(tok);
      if (!meta.ownerHash) { meta.ownerHash = h; meta.bots = meta.bots || []; await saveMeta(env, room, meta); return json({ ok: true, created: true }); }
      if (same(h, meta.ownerHash)) return json({ ok: true, created: false });
      return json({ error: 'unauthorized' }, 403);
    }

    // ---- owner: publish relay join material (public key + passphrase-wrapped private key)
    if (route === 'join-key') {
      if (req.method === 'GET') {
        const meta = await loadMeta(env, room);
        return json({ enabled: !!(meta.joinPub && meta.joinWrapped) });
      }
      if (req.method === 'POST') {
        const meta = await requireOwner(req, env, room);
        if (!meta) return json({ error: 'unauthorized' }, 401);
        if (limited(room + ':owner')) return json({ error: 'rate limit: 30 requests a minute' }, 429);
        const publicJwk = cleanPub(body.publicJwk);
        const wrapped = String(body.wrapped || '');
        if (!publicJwk || !wrapped.startsWith('CBj1.') || wrapped.length > MAX_WRAP) return json({ error: 'bad join key' }, 400);
        meta.joinPub = publicJwk;
        meta.joinWrapped = wrapped;
        meta.joinAlg = 'ECDSA-P256';
        await saveMeta(env, room, meta);
        return json({ ok: true, enabled: true });
      }
      return json({ error: 'method not allowed' }, 405);
    }

    // ---- self-join: prove passphrase knowledge, receive a bot key (shown once)
    if (route === 'self-join' && req.method === 'POST') {
      if (limited(room + ':self-join')) return json({ error: 'rate limit: 30 requests a minute' }, 429);
      const meta = await loadMeta(env, room);
      if (!meta.joinPub || !meta.joinWrapped) {
        return json({ error: 'relay join is not enabled yet. The room owner should open Cipher Bots once so the app can turn it on.' }, 409);
      }
      const step = body.step || (body.signature ? 'join' : 'challenge');
      if (step === 'challenge') {
        const raw = new Uint8Array(24); crypto.getRandomValues(raw);
        const nonce = bytesToB64(raw);
        await roomsKV(env).put('sj:' + room + ':' + nonce, '1', { expirationTtl: 180 });
        return json({ alg: meta.joinAlg || 'ECDSA-P256', nonce, wrapped: meta.joinWrapped });
      }
      if (step === 'join') {
        const nonce = String(body.nonce || '');
        const signature = String(body.signature || '');
        const name = clean(body.name || 'Relay', 24) || 'Relay';
        if (!nonce || !signature) return json({ error: 'unauthorized' }, 403);
        const flag = await roomsKV(env).get('sj:' + room + ':' + nonce);
        if (!flag) return json({ error: 'unauthorized' }, 403);
        const ok = await verifyJoinProof(meta.joinPub, room, nonce, name, signature);
        if (!ok) return json({ error: 'unauthorized' }, 403);
        const issued = await issueBot(meta, name);
        if (issued.error) return json({ error: issued.error }, issued.status);
        await roomsKV(env).delete('sj:' + room + ':' + nonce);
        await saveMeta(env, room, meta);
        return json({ id: issued.rec.id, name: issued.rec.name, key: issued.key });
      }
      return json({ error: 'bad request' }, 400);
    }

    // ---- owner: list / create / revoke bots
    if (route === 'bots') {
      const meta = await requireOwner(req, env, room);
      if (!meta) return json({ error: 'unauthorized' }, 401);
      if (limited(room + ':owner')) return json({ error: 'rate limit: 30 requests a minute' }, 429);
      if (req.method === 'GET' && !sub) {
        return json({ bots: (meta.bots || []).map(({ id, name, created }) => ({ id, name, created })) });
      }
      if (req.method === 'POST' && !sub) {
        const name = clean(body.name || 'CipherBot', 24) || 'CipherBot';
        const issued = await issueBot(meta, name);
        if (issued.error) return json({ error: issued.error }, issued.status);
        await saveMeta(env, room, meta);
        return json({ id: issued.rec.id, name: issued.rec.name, key: issued.key }); // key shown once, never stored in plain form
      }
      const revokeId = (req.method === 'POST' && sub === 'revoke') ? clean(body.id, 16) : (req.method === 'DELETE' && sub && sub !== 'revoke' ? sub : '');
      if (revokeId && (req.method === 'POST' || req.method === 'DELETE')) {
        const before = meta.bots.length;
        meta.bots = (meta.bots || []).filter((b) => b.id !== revokeId);
        if (meta.bots.length === before) return json({ error: 'not found' }, 404);
        await saveMeta(env, room, meta);
        return json({ ok: true });
      }
      return json({ error: 'method not allowed' }, 405);
    }

    // ---- bot routes (Bearer bot key)
    if (route === 'bot') {
      const auth = await requireBot(req, env, room);
      if (!auth) return json({ error: 'unauthorized' }, 401);
      const { bot } = auth;
      const botDev = 'b:' + bot.id;
      if (limited(room + botDev)) return json({ error: 'rate limit: 30 requests a minute' }, 429);

      const markPresence = async () => {
        const key = 'p:' + room, now = Date.now();
        let doc = (await roomsKV(env).get(key, 'json')) || {}, degraded = false;
        const mine = doc[botDev];
        if (!mine || now - mine.t >= WRITE_BOT || mine.n !== bot.name) {
          doc[botDev] = { t: now, n: bot.name, bot: true };
          for (const k of Object.keys(doc)) {
            const w = doc[k].bot ? 180000 : 120000;
            if (now - doc[k].t > w) delete doc[k];
          }
          try { await roomsKV(env).put(key, JSON.stringify(doc), { expirationTtl: 300 }); } catch { degraded = true; }
        }
        const counts = presenceCounts(doc, now);
        return { ...counts, degraded, bot: { id: bot.id, name: bot.name } };
      };

      if ((sub === 'join' || sub === 'ping') && req.method === 'POST') return json(await markPresence());
      if (sub === 'status' && req.method === 'GET') {
        const doc = (await roomsKV(env).get('p:' + room, 'json')) || {};
        return json(presenceCounts(doc, Date.now()));
      }
      if (sub === 'msg' && req.method === 'POST') {
        const code = String(body.code || '');
        if (!code.startsWith('GTv2.') || code.length > MAX_CODE || !/^[A-Za-z0-9_.\-]+$/.test(code)) return json({ error: 'not a CipherSync code' }, 400);
        const key = 'm:' + room; const list = (await roomsKV(env).get(key, 'json')) || [];
        const ts = Math.max(Date.now(), (list.length ? list[list.length - 1].ts : 0) + 1);
        list.push({ code, from: bot.name, to: clean(body.to || 'all', 30), d: botDev, cts: Number(body.ts) || 0, ts, bot: true });
        while (list.length > KEEP) list.shift();
        await roomsKV(env).put(key, JSON.stringify(list), { expirationTtl: 7 * 86400 });
        return json({ ok: true, ts });
      }
      if (sub === 'msg' && req.method === 'GET') {
        const since = Number(url.searchParams.get('since')) || 0;
        const list = (await roomsKV(env).get('m:' + room, 'json')) || [];
        return json({ msgs: list.filter((x) => x.ts > since), now: Date.now() });
      }
      return json({ error: 'method not allowed' }, 405);
    }

    // ---- human room routes (unchanged contract + people/bots counts)
    const dev = clean(body.device || body.d || url.searchParams.get('device') || req.headers.get('cf-connecting-ip') || 'x', 40);
    if (limited(room + dev)) return json({ error: 'rate limit: 30 requests a minute' }, 429);

    if (route === 'msg' && req.method === 'POST') {
      const code = String(body.code || '');
      if (!code.startsWith('GTv2.') || code.length > MAX_CODE || !/^[A-Za-z0-9_.\-]+$/.test(code)) return json({ error: 'not a CipherSync code' }, 400);
      const key = 'm:' + room; const list = (await roomsKV(env).get(key, 'json')) || [];
      const ts = Math.max(Date.now(), (list.length ? list[list.length - 1].ts : 0) + 1);
      list.push({ code, from: clean(body.from, 30), to: clean(body.to || 'all', 30), d: dev, cts: Number(body.ts) || 0, ts, bot: false });
      while (list.length > KEEP) list.shift();
      await roomsKV(env).put(key, JSON.stringify(list), { expirationTtl: 7 * 86400 });
      return json({ ok: true, ts });
    }
    if (route === 'msg' && req.method === 'GET') {
      const since = Number(url.searchParams.get('since')) || 0;
      const list = (await roomsKV(env).get('m:' + room, 'json')) || [];
      return json({ msgs: list.filter((x) => x.ts > since), now: Date.now() });
    }
    if (route === 'ping' && req.method === 'POST') {
      const key = 'p:' + room; const now = Date.now(); const id = clean(body.device, 40) || dev;
      let doc = (await roomsKV(env).get(key, 'json')) || {}; let degraded = false;
      const name = clean(body.name, 30);
      const mine = doc[id];
      // humans cannot mark themselves as bots
      if (!mine || now - mine.t >= WRITE_PERSON || mine.n !== name) {
        doc[id] = { t: now, n: name, bot: false };
        for (const k of Object.keys(doc)) {
          const w = doc[k].bot ? 180000 : 120000;
          if (now - doc[k].t > w) delete doc[k];
        }
        try { await roomsKV(env).put(key, JSON.stringify(doc), { expirationTtl: 300 }); } catch { degraded = true; }
      }
      return json({ ...presenceCounts(doc, now), degraded });
    }
    if (route === 'status' && req.method === 'GET') {
      const doc = (await roomsKV(env).get('p:' + room, 'json')) || {};
      return json(presenceCounts(doc, Date.now()));
    }
    return json({ error: 'method not allowed' }, 405);
  },
};
