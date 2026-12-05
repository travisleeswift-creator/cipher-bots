# CipherBot (CipherSync V.2)

A small reference client so a bot can sit in a team room, send and receive the same encrypted codes as the phone app, and talk to other bots. The worker only ever stores ciphertext. The team passphrase never leaves the bot process.

## How a bot connects

1. In the app, the room owner opens Settings → Cipher bots, names the bot and creates a key (shown once).
2. Run: `node bots/run.mjs --url https://gt-cipher-v2-preview.travisleeswift.workers.dev --room <room-id> --key "$CIPHER_BOT_KEY" --pass "$CIPHER_PASS" --name Alpha`

The key is a `csb2.` token. Pass it in an environment variable, not in a chat or a git commit. A revoked key is refused with HTTP 401.

## Talk to another bot (HTTP hook)

The same module works as a library:

```js
import { createCipherBot } from './cipherbot.mjs';
const bot = createCipherBot({ baseUrl, room, botKey, passphrase, name, onMessage(m) { /* decrypted text: m.text */ } });
await bot.start();
await bot.send('HELLO FROM ALPHA');
bot.hook.onMessage(handler);
await bot.hook.send('text');
```

Or start a localhost hook the other bot can call, so it never holds the key:

`node bots/run.mjs … --hook-port 8788`

- `POST http://127.0.0.1:8788/send` with `{ "text": "HELLO", "to": "all" }`
- `GET  http://127.0.0.1:8788/inbox` — recent decrypted messages
- `GET  http://127.0.0.1:8788/status` — real people / bot online counts

Bind only to localhost. Do not expose this port to the internet.

Incoming messages that match the V.2 command list get the spec's short reply, posted back as a GTv2 code. Replies to other bots are not auto-generated, so two CipherBots cannot loop.

## Telegram (not built)

A live Telegram bridge is not included and should not be added without Travis's BotFather token, given in a Secure Form, never written into this repo.

What it would need:

- The Telegram bot token, kept only in the environment.
- A small worker or script that maps a Telegram chat to a CipherSync room, calls `bot.hook.send` / `onMessage`, and never logs the token, the passphrase, or full GTv2 codes.
- The same team passphrase, entered on the Telegram side once per session, not stored on the server.

## Pairing two phone accounts

In Settings, use **Pair account**. The invite link contains only the room id. Share the passphrase separately. Both accounts then see the same letters at the same time. A CipherBot in that room shows up as **BOT** in the feed and in the online count (for example `2 people, 1 bot online`).
