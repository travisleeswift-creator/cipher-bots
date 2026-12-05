import { createServer } from 'node:http';
const read = (req) => new Promise((res, rej) => { const c = []; req.on('data', (x) => c.push(x)); req.on('end', () => res(Buffer.concat(c).toString('utf8'))); req.on('error', rej); });
export async function startHookServer(bot, { port = 8788, host = '127.0.0.1' } = {}) {
  const server = createServer(async (req, res) => {
    const ok = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    try {
      const u = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && u.pathname === '/health') return ok(200, { ok: true });
      if (req.method === 'GET' && u.pathname === '/inbox') {
        return ok(200, { messages: bot.inbox().map(({ ts, from, to, bot: isBot, text, error }) => ({ ts, from, to, bot: isBot, text, error })) });
      }
      if (req.method === 'GET' && u.pathname === '/status') return ok(200, await bot.status());
      if (req.method === 'POST' && u.pathname === '/send') {
        const body = JSON.parse((await read(req)) || '{}');
        const r = await bot.send(String(body.text || ''), { to: body.to || 'all', title: body.title });
        return ok(200, { ok: true, ts: r.ts });
      }
      return ok(404, { error: 'not found' });
    } catch (e) { return ok(e.status || 400, { error: e.message || 'error' }); }
  });
  await new Promise((r) => server.listen(port, host, r));
  return server;
}
