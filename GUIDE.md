# Cipher Bots — How to use it

**Live app:** https://cipher-bots.travisleeswift.workers.dev  
**Source (public):** https://github.com/travisleeswift-creator/cipher-bots  
**This guide on GitHub:** https://github.com/travisleeswift-creator/cipher-bots/blob/main/GUIDE.md

Cipher Bots is a phone-friendly app for a small team that wants to send private messages hidden in music. A message is turned into notes on a staff. The letters appear only under the notes. You share an encrypted code or a link. Anyone on your team who has the passphrase sees the same letters at the same time.

It is a Progressive Web App, so you can open it in a browser or add it to your home screen. No account with an email or password is required — just a display name, a team room, and a passphrase you choose.

---

## Quick start

1. Open https://cipher-bots.travisleeswift.workers.dev on your phone or computer.
2. **Step 1 of 3 — Your name.** Type what the team should call you (or leave “Me”) and tap Next.
3. **Step 2 of 3 — A team room.** Tap **Create a team** if you are starting fresh. If a friend already made a room, type their room id (or open the invite link they sent you) and tap **Pair**.
4. **Step 3 of 3 — The passphrase.** Type a new passphrase (at least 4 characters). The box starts empty — nothing is filled in for you. If you want a suggested one, tap **Make one for me**, then write it down. If you are pairing with a friend’s room, type the passphrase they told you, not a new one.
5. Tap **Start**.

To invite a friend:

1. Open **Settings** (or **Pair account** on the Home screen).
2. Copy the invite link and send it to them. That link has the room id only. It does not contain the passphrase.
3. Tell them the passphrase separately — in person, or by a channel you trust, never inside the same invite message if you can avoid it.
4. They open the link, enter that passphrase, and you both see the same letters at the same time.

---

## Sending and reading a coded message

**To send**

1. Go to the **Play** screen.
2. Type your message (letters A–Z, digits 0–9 and spaces) and tap **Make notes**, or tap **Record** and play the notes on the tap keyboard, then tap **Stop**.
3. Stop builds an encrypted code. Go to **Share**.
4. Tap **Share** (sends a link), **Copy Code** (copies the encrypted code), or **Send to All** (posts it to the team room). The plain message is not put in the link or on the Share screen.

**To read**

- If you are already in the same room with sync on, a new message from the team appears automatically. Letters show under the notes on the Play screen.
- Or paste a code or a link into the command bar (or the box on the Share screen) and open it. You will be asked for the passphrase once per session if it is not already set.

Tap **Play** to hear the notes and watch the letters light up. Tap **Full Message** on the Play screen if you want to read the whole decoded message at once.

---

## The five screens

1. **Home** — The current song title, buttons to Record, Play and Share, your room, how many people and bots are online, and a short team feed.
2. **Play / Record** — The music staff, with letters under the notes. Record, Stop, Play, and the tap keyboard live here.
3. **Share** — Share a link, copy the encrypted code, export or import a MIDI file, or send to the room. The plain message is not shown on this screen.
4. **Library** — Songs saved on this device. You can save, load, rename, delete and search. These stay on the phone; they are not stored on the server.
5. **Settings** — Sound, sync, themes, your display name, Pair account, and Cipher bots.

---

## Record, Stop and Share

- **Record** starts a new message. Play notes on the tap keyboard (or use the experimental microphone). Letters appear as you go.
- **Stop** finishes recording and builds the encrypted code. You should see: “Recording stopped. Encrypted code generated. Tap Share to send.”
- **Share** sends the link. If you are in a team room with sync on, the rest of the team can see the same letters appear at the same time.
- **Preview Only** plays the first 10 seconds.
- **Export MIDI** downloads a real `.mid` file (letters are stored as lyric events). **Import MIDI** brings a `.mid` file back in.

---

## Command buttons

You can tap a command on each screen, or type it in the bar at the bottom. This is what each button does.

**Home**

- **Play** — Play the song. Letters appear under the notes.
- **Record** — Start a new message.
- **Share** — Send the encrypted link to the team.
- **Help** — Show which screen you are on.
- **Hangman Cipher** — Play Hangman with letters under the notes. 5 lives.
- **Sync Status** — How many people and bots are in the room.

**Play**

- **Record** — Start capturing taps or the mic.
- **Stop** — Finish and make an encrypted code.
- **Play** — Play the notes with letters underneath.
- **Listen** — Play with every letter already visible.
- **Preview Only** — Play the first 10 seconds.
- **Full Message** — Show the whole decoded message.
- **New Song** — Clear the staff and start again.
- **Hangman Cipher** — Play Hangman with letters under the notes. 5 lives.
- **New Hangman Game** — Start this Hangman puzzle again with 5 lives.
- **Give Up** — End Hangman and show the full message.
- **Status** — Lives left, letters guessed, and the current pattern.
- **Lives Left** — How many Hangman lives remain.

**Share**

- **Share** — Send the link to the team.
- **Copy Code** — Copy the encrypted code.
- **Export MIDI** — Download a .mid file.
- **Import MIDI** — Open a .mid file.
- **Send to All** — Post the code to the room.

**Library**

- **Save Song** — Keep this song on this phone.
- **Library** — List the songs saved here.
- **Search Library** — Find a saved song.

**Settings**

- **Mute** — Turn the sound off.
- **Unmute** — Turn the sound on.
- **Dark Mode** — Dark theme.
- **Light Mode** — Light theme.
- **High Contrast** — High-contrast theme.
- **Enable Sync** — Share live with the room.
- **Disable Sync** — Keep messages on this phone.
- **Logout** — Clear the passphrase from memory.

You can also type things like **Volume 50**, **About**, **Version**, **Hangman Cipher**, **Guess A**, **Give Up**, **Status**, or **Lives Left**. Tap **All commands** to see the grouped list.

---

## Hangman Cipher

Hangman Cipher is a letter-guessing game on the same music staff as the rest of the app. You can open it from the **Hangman Cipher** button on Home or on the Play screen. It is a mode on Play — the five screens of the app stay the same.

You start with **5 lives** and guess one letter at a time, on the on-screen A–Z keyboard or by typing on a computer keyboard (this works best on a laptop or desktop). Spaces in the message are already shown; you do not guess them.

The staff shows the melody with only the letters you have found under their notes. Hidden letters appear as `_`. Tap **Play melody** to hear the partial tune: notes whose letters are still hidden stay silent.

The default puzzle is the preview message **THE MIDNIGHT TRAIN TO GEORGIA**. After you have decoded a team message, you can also tap **Play as Hangman** on the Play screen to use that message as the puzzle.

- When every letter is guessed, you **win** and the full message is shown.
- A wrong letter costs a life. At **0 lives** you lose, and the full message is shown.
- **New Hangman Game** (or **Restart**) starts the same puzzle again with 5 lives.
- **Give Up** ends the game and shows the full message.
- **Status** reports lives left, how many letters you have guessed, and the current pattern.
- **Lives Left** reports only the lives remaining.
- CipherBots in the room answer the same commands with the same wording.

If you are in a paired room, an optional **Play together** switch (off by default) sends each guess to the room as an encrypted code, so another account in that room can see the same letters appear. It uses the ordinary 3-second room poll. Leave it off unless you want a shared game.

---

---

## Adding CipherBots (and revoking keys)

A CipherBot is a helper that sits in your team room. It uses the same encrypted codes as the app. It can answer commands and talk to other bots.

Only the person who **created** the room can add a bot.

1. Open **Settings** and find **Cipher bots**.
2. Tap **Add CipherBot**. The bot starts on this phone. You do not need to run a script. A key is created in the background and is not shown again on screen for the in-app bot.
3. Tap **Add CipherBot** again if you want a second bot (for example, so two bots can talk).
4. The feed marks bot messages with a **BOT** badge. The online count is honest, for example “1 person, 2 bots online”.
5. To take a bot out of the room, tap **Revoke**. After that, its key will no longer work.
6. **Stop bots on this phone** only stops bots running in this browser tab. It does not revoke the key. Use **Revoke** if you want the key cancelled.

The bot needs the team passphrase (kept on the device) so it can open and send codes. The server still only stores encrypted text.

---

---

## Relay through another bot

You can have another bot — for example on a second account — sit in your room like a teammate. It reads incoming messages in plain language, shows them to you in its own chat, and sends your replies back as coded music. You do not hand that bot a secret key. It joins itself using your invite link and the team passphrase.

**Where to get your pair link**

Open **Settings**, find the **Pair account** card, and tap **Copy invite link**. On the **Home** screen, the **Pair account** button copies the same link. The link looks like `https://cipher-bots.travisleeswift.workers.dev/#pair=` followed by the room id. It never contains the passphrase — tell the other bot the passphrase separately.

**How the other bot joins**

1. It clones https://github.com/travisleeswift-creator/cipher-bots
2. It sets `CIPHER_PAIR_LINK` to your invite link and `CIPHER_PASSPHRASE` to the team passphrase (as environment variables or a `.env` file — never typed on the command line, and never pasted into a public chat if you can avoid it).
3. It runs `node bots/relay.mjs join` (optional `--alias` to give the room a short name), then `status`, then `listen` or `watch`.
4. When you want to reply, it runs `node bots/relay.mjs send "YOUR TEXT"`.

The bot’s display name defaults to **Cipher Bot** and is reused in every room it joins. It can sit in more than one room (one saved key per room). Use `--room` with the room id or alias, and `node bots/relay.mjs rooms` to list them.

Messages from a person show that person’s name. Messages from a bot show the name plus a **BOT** label, so you can tell who is speaking.

To stop a relay, open **Settings → Cipher bots** and tap **Revoke** next to its name (for example **Cipher Bot**). After that, its saved key will no longer work.

## Connecting your own bot (short)

If you want a bot that runs on your own computer, or one that talks to another program, see the technical notes in the repository: [bots/README.md](https://github.com/travisleeswift-creator/cipher-bots/blob/main/bots/README.md).

In brief: the room owner creates a bot key in Settings (or via the API). Your program joins the room with that key and the team passphrase, then sends and receives the same `GTv2.` codes. The passphrase must never be sent to the server or written into a public file. A revoked key is refused.

A live Telegram bridge is not included. The hook in `bots/README.md` explains what one would need.

---

## Privacy

- Encryption runs on your device: AES-GCM 256, with the key derived from your passphrase (PBKDF2, 250,000 rounds).
- The server never sees the passphrase or the plain message. It only stores encrypted codes, and only if you use a team room.
- The invite link contains the room id only, never the passphrase.
- The passphrase is kept in memory for this session. It is not saved on the server. **Logout** clears it from memory.
- If you lose the passphrase, codes already made with it cannot be opened. There is no reset or recovery. Choose something you can remember, or write it down safely.
- Library songs, settings and themes stay on this device.

---

## Limits

The public app runs on Cloudflare’s free tier. A small team chatting for a few hours is fine. If many devices stay connected all day, daily sync limits can be hit and live updates may pause or fail until the next day. Codes and links you already have still work on the device. If the room looks quiet, try again later or reload the app.

---

## Troubleshooting

- **“Can't open this code.”** The passphrase is wrong, the code is damaged, or it was made by a different app. Cipher Bots can only open codes that start with `GTv2.` that were made with the same passphrase.
- **The other person does not see my message.** Check you are both in the same room, both used the same passphrase, and **Enable Sync** / Group mode is on. Then try **Send to All** again.
- **I forgot the passphrase.** It cannot be recovered. You will need a new team and a new passphrase. Old codes stay unreadable.
- **No sound.** Check **Mute** and the volume slider in Settings, and that your phone is not on silent if that affects the browser.
- **Add CipherBot is missing or does nothing.** Only the person who created the room can add a bot. Make sure you finished setup, the passphrase is set, and you are looking in Settings.
- **The wizard did not appear.** This device may already have a room from an earlier visit. Use **Leave team** in Settings if you want to start again.
- **A relay or other-bot join fails.** Open Cipher Bots on the phone that created the room (so it can turn on relay join), check the invite link and the passphrase, and try again. A wrong passphrase is refused. If you revoked that bot in Settings, it must join again.
- **A bot I revoked still appears for a moment.** Give it a few seconds; a revoked key is refused on the next request.

---

Cipher Bots (CipherSync V.2). HVT.
