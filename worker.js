// CipherSync V.2 room + bot back end. Stores ciphertext only. Never stores passphrases or raw bot keys.
const ROOM_RE = /^[a-z0-9]{10}$/;
const MAX_CODE = 8192, KEEP = 20, LIMIT = 30, MAX_BOTS = 8;
const ONLINE_PERSON_MS = 30000, ONLINE_BOT_MS = 90000;
const WRITE_PERSON = 20000, WRITE_BOT = 60000;
const hits = new Map();
const roomsKV = (env) => env.CIPHER_BOTS_ROOMS || env.GT_V2_ROOMS;

const json = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors(extra.origin), ...extra.headers },
});
function cors(origin) {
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

async function loadMeta(env, room) { return (await roomsKV(env).get('b:' + room, 'json')) || { ownerHash: '', bots: [] }; }
async function saveMeta(env, room, meta) {
  await roomsKV(env).put('b:' + room, JSON.stringify({ ownerHash: meta.ownerHash, bots: meta.bots }), { expirationTtl: 30 * 86400 });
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

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS' && url.pathname.startsWith('/api/')) return new Response(null, { status: 204, headers: cors() });
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);

    const m = /^\/api\/room\/([^/]+)(?:\/(msg|ping|status|claim|bots|bot))?(?:\/(join|ping|msg|status|revoke|([a-z0-9]{6,16})))?$/.exec(url.pathname);
    if (!m) return json({ error: 'not found' }, 404);
    const room = m[1], route = m[2] || '', sub = m[3] || '';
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

    // ---- owner: list / create / revoke bots
    if (route === 'bots') {
      const meta = await requireOwner(req, env, room);
      if (!meta) return json({ error: 'unauthorized' }, 401);
      if (limited(room + ':owner')) return json({ error: 'rate limit: 30 requests a minute' }, 429);
      if (req.method === 'GET' && !sub) {
        return json({ bots: (meta.bots || []).map(({ id, name, created }) => ({ id, name, created })) });
      }
      if (req.method === 'POST' && !sub) {
        if ((meta.bots || []).length >= MAX_BOTS) return json({ error: 'bot limit reached' }, 400);
        const name = clean(body.name || 'CipherBot', 24) || 'CipherBot';
        const raw = new Uint8Array(32); crypto.getRandomValues(raw);
        const bytesToB64 = (u) => {
          let s = ''; for (const x of u) s += String.fromCharCode(x);
          return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        };
        const key = 'csb2.' + bytesToB64(raw);
        const id = bytesToB64(raw.slice(0, 6)).replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 10) || 'bot' + Date.now().toString(36).slice(-6);
        const rec = { id, name, hash: await sha256(key), created: Date.now() };
        meta.bots.push(rec);
        await saveMeta(env, room, meta);
        return json({ id, name, key }); // key shown once, never stored in plain form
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
        } else {
          // cheap path: no KV write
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
