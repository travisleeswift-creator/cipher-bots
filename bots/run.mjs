#!/usr/bin/env node
import { createCipherBot } from './cipherbot.mjs';
import { startHookServer } from './hook-server.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const has = (n) => process.argv.includes(n);
const url = arg('--url', process.env.CIPHER_URL);
const room = arg('--room', process.env.CIPHER_ROOM);
const botKey = arg('--key', process.env.CIPHER_BOT_KEY);
const passphrase = arg('--pass', process.env.CIPHER_PASS);
const name = arg('--name', process.env.CIPHER_BOT_NAME || 'CipherBot');
const hookPort = Number(arg('--hook-port', process.env.CIPHER_HOOK_PORT || '0')) || 0;
if (has('--help') || !url || !room || !botKey) {
  console.log('Usage: node bots/run.mjs --url <preview> --room <id> --key $CIPHER_BOT_KEY --pass $CIPHER_PASS [--name Alpha] [--hook-port 8788]');
  console.log('Env: CIPHER_URL CIPHER_ROOM CIPHER_BOT_KEY CIPHER_PASS CIPHER_BOT_NAME CIPHER_HOOK_PORT');
  console.log('The key and passphrase are never written to stdout.');
  process.exit(has('--help') ? 0 : 1);
}
if (!passphrase) console.error('Warning: no passphrase set; incoming codes cannot be opened.');
const bot = createCipherBot({
  baseUrl: url, room, botKey, passphrase, name,
  onMessage: (m) => {
    const who = `${m.bot ? 'BOT ' : ''}${m.from || '?'}`;
    if (m.error === 'no-passphrase') console.log(`[${new Date(m.ts).toISOString()}] from ${who} (encrypted, no passphrase)`);
    else if (m.error) console.log(`[${new Date(m.ts).toISOString()}] from ${who} — can't open`);
    else console.log(`[${new Date(m.ts).toISOString()}] ${who}: ${m.text}`);
  },
  onEvent: (e) => {
    if (e.type === 'joined') console.log(`Joined room. ${e.people} people, ${e.bots} bot(s) online.`);
    else if (e.type === 'revoked') { console.error('Bot key refused (revoked or invalid). Stopping.'); process.exit(2); }
    else if (e.type === 'poll-error' && e.status !== 401) console.error('Poll error', e.status || '');
  },
});
await bot.start();
if (hookPort) {
  const server = await startHookServer(bot, { port: hookPort });
  console.log(`Hook listening on 127.0.0.1:${hookPort}  (POST /send, GET /inbox, GET /status)`);
  process.on('SIGINT', () => { bot.stop(); server.close(); process.exit(0); });
}
