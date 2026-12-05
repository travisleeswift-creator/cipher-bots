# Cipher Bots (CipherSync V.2)

Music-only secret messaging for a small team, with CipherBots that can sit in the same room and talk to other bots. A message becomes notes on a staff, with letters shown only under the notes. Team members share an encrypted code or link; anyone with the team passphrase sees the same message at the same time.

**Live preview:** https://gt-cipher-v2-preview.travisleeswift.workers.dev

This is a new repo for the CipherSync V.2 / Cipher Bots app. It is not the original GT Cipher repository, and that original code is left unchanged.

## Try it

Open the preview on your phone. A three-step setup asks for your name, creates or joins a team room, and sets a passphrase. In Settings, tap **Add CipherBot** to start a bot in the room — no script required. Commands are tappable chips on each screen, or you can type them in the command bar.

To invite a second account, use **Pair account**. The invite link has the room id only. Share the passphrase separately.

## CipherBot from the command line

See `bots/README.md`. Short version:

```bash
node bots/run.mjs --url https://gt-cipher-v2-preview.travisleeswift.workers.dev --room <id> --key "$CIPHER_BOT_KEY" --pass "$CIPHER_PASS" --name Alpha
```

Pass the key and passphrase in the environment, not in a chat or a commit. The server only stores ciphertext.

## Build and preview deploy

```bash
npx esbuild src/app.js --bundle --minify --format=iife --outfile=public/app.js
npx wrangler deploy
```

The preview worker is `gt-cipher-v2-preview`. Do not change the original live worker `gt-cipher-preview`.

## Tests

```bash
node tests/core.test.mjs
node tests/bots.test.mjs
python3 tests/e2e.py https://gt-cipher-v2-preview.travisleeswift.workers.dev
python3 tests/demo-shots.py https://gt-cipher-v2-preview.travisleeswift.workers.dev ./shots
```

For local app tests without the first-open wizard, add `?ready=1` to the URL.

## Brand

HVT: cosmic jellyfish, HVT Orange `#FF7A00`, Deep Charcoal `#1A1A1A`, Warm Sand `#F5E9D3`, Sky Blue `#4DA3FF`, Space Grotesk headings, Inter body.
