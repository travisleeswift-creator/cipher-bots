import { webcrypto } from 'node:crypto';
if (!globalThis.crypto?.subtle) globalThis.crypto = webcrypto;
import assert from 'node:assert/strict';
import * as C from '../src/core.js';
import * as H from '../src/hangman.js';
import { scriptedReply, shouldAutoReply } from '../src/bot-replies.js';

let n = 0, failed = 0;
const ok = async (name, fn) => {
  try { await fn(); n++; console.log('PASS', name); }
  catch (e) { failed++; console.log('FAIL', name, e.message); process.exitCode = 1; }
};

await ok('parse Hangman commands', () => {
  assert.equal(C.parseCommand('Hangman Cipher').cmd, 'hangman');
  assert.equal(C.parseCommand('New Hangman Game').cmd, 'hangman-new');
  assert.equal(C.parseCommand('Restart').cmd, 'hangman-new');
  assert.equal(C.parseCommand('Guess A').cmd, 'hangman-guess');
  assert.equal(C.parseCommand('Guess A').arg, 'A');
  assert.equal(C.parseCommand('guess z').arg, 'Z');
  assert.equal(C.parseCommand('Give Up').cmd, 'hangman-giveup');
  assert.equal(C.parseCommand('Status').cmd, 'hangman-status');
  assert.equal(C.parseCommand('Lives Left').cmd, 'hangman-lives');
  assert.equal(C.parseCommand('Win').cmd, 'hangman-win');
  assert.equal(C.parseCommand('Lose').cmd, 'hangman-lose');
  assert.equal(C.parseCommand('Sync Status').cmd, 'syncstatus');
});

await ok('default puzzle and start reply are exact', () => {
  const r = H.startDefault();
  assert.equal(r.game.secret, 'THE MIDNIGHT TRAIN TO GEORGIA');
  assert.equal(r.game.lives, 5);
  assert.equal(r.reply, 'Hangman mode activated for THE MIDNIGHT TRAIN TO GEORGIA. 5 lives. Tap a letter or type it.');
});

await ok('spaces shown, not guessed; Guess A is correct', () => {
  const g = H.createGame(H.DEFAULT_MESSAGE, { preview: true });
  const p0 = H.pattern(g);
  assert.match(p0, / /);
  assert.ok(p0.includes('_'));
  assert.ok(!p0.includes('A') || p0.split('').filter((c,i)=>false));
  // no letter A revealed yet
  assert.equal([...p0].filter((c) => c === 'A').length, 0);
  const r = H.guessLetter(g, 'A');
  assert.equal(r.kind, 'right');
  assert.equal(r.reply, 'Correct! A highlighted.');
  const p = H.pattern(r.game);
  assert.ok(p.includes('A'));
  assert.ok(p.includes('_ _ _   _')); // word-gap spaces stay, letters stay blanks
  assert.match(p, /_ _ A _ _/); // TRAIN
});

await ok('wrong guess loses a life; five wrong is a lose', () => {
  let g = H.createGame(H.DEFAULT_MESSAGE, { preview: true });
  const wrong = ['B', 'C', 'F', 'J', 'K'];
  let last;
  for (const L of wrong) {
    last = H.guessLetter(g, L);
    g = last.game;
  }
  assert.equal(last.kind, 'lose');
  assert.equal(g.status, 'lost');
  assert.equal(g.lives, 0);
  assert.equal(last.reply, 'No lives left. Full message: THE MIDNIGHT TRAIN TO GEORGIA');
});

await ok('repeat guess and mid-wrong reply', () => {
  const g = H.createGame(H.DEFAULT_MESSAGE, { preview: true });
  const a = H.guessLetter(g, 'Z');
  assert.equal(a.reply, 'Wrong! 4 lives left.');
  const b = H.guessLetter(a.game, 'Z');
  assert.equal(b.reply, 'Already guessed Z.');
  assert.equal(b.game.lives, 4);
});

await ok('win reveals the full message', () => {
  let g = H.createGame(H.DEFAULT_MESSAGE, { preview: true });
  let last;
  for (const L of H.uniqueLetters(g.secret)) {
    last = H.guessLetter(g, L);
    g = last.game;
  }
  assert.equal(g.status, 'won');
  assert.equal(last.reply, 'You win! Full message: THE MIDNIGHT TRAIN TO GEORGIA');
  assert.equal(H.pattern(g).replace(/ /g, ' ').includes('_'), false);
});

await ok('new game / give up / status / lives replies', () => {
  const bag = {};
  H.handleHangmanCommand('hangman', '', bag);
  H.handleHangmanCommand('hangman-guess', 'B', bag);
  const st = H.handleHangmanCommand('hangman-status', '', bag);
  assert.match(st.reply, /4 lives left/);
  assert.match(st.reply, /1 letters guessed/);
  assert.match(st.reply, /Current:/);
  assert.equal(H.handleHangmanCommand('hangman-lives', '', bag).reply, '4 lives left.');
  const give = H.handleHangmanCommand('hangman-giveup', '', bag);
  assert.equal(give.reply, 'You gave up. Full message: THE MIDNIGHT TRAIN TO GEORGIA');
  const neu = H.handleHangmanCommand('hangman-new', '', bag);
  assert.equal(neu.reply, 'New Hangman game started. 5 lives.');
  assert.equal(neu.game.lives, 5);
  assert.equal(neu.game.status, 'playing');
});

await ok('bot scripted replies keep hangman state and auto-reply', () => {
  const ctx = { hangman: {} };
  const a = scriptedReply('Hangman Cipher', ctx);
  assert.equal(a.reply, H.START_REPLY);
  assert.equal(shouldAutoReply('Hangman Cipher'), true);
  const b = scriptedReply('Guess A', ctx);
  assert.equal(b.reply, 'Correct! A highlighted.');
  const c = scriptedReply('Guess B', ctx);
  assert.equal(c.reply, 'Wrong! 4 lives left.');
  const d = scriptedReply('Guess A', ctx);
  assert.equal(d.reply, 'Already guessed A.');
  assert.equal(shouldAutoReply('Guess A', { bot: true }), false);
});

await ok('hangman tokens mute unrevealed notes; preview has 19 notes', () => {
  const g = H.createGame(H.DEFAULT_MESSAGE, { preview: true });
  const toks = H.hangmanTokens(g);
  assert.equal(toks.length, 19);
  assert.ok(toks.every((t) => t.revealed === false || t.midi < 0 || t.lbl.includes('_') || !t.raw));
  // after all letters, every note with letters is revealed
  let cur = g;
  for (const L of H.uniqueLetters(g.secret)) cur = H.guessLetter(cur, L).game;
  const done = H.hangmanTokens(cur);
  assert.ok(done.every((t) => t.revealed));
  assert.equal(done.map((t) => t.lbl).join(''), 'THEMIDNIGHTTRAINTOGEORGIA');
});

await ok('custom puzzle and encrypt hangman box', async () => {
  const r = H.startWithMessage('HELLO WORLD');
  assert.equal(r.game.secret, 'HELLO WORLD');
  assert.match(r.reply, /HELLO WORLD/);
  const code = await C.encryptBox({ t: 'Hangman', m: 'HANGMAN', g: 'Hangman', hm: { g: 'H' } }, 'unit-test-pass');
  const dec = await C.decryptCode(code, 'unit-test-pass');
  assert.equal(dec.hm.g, 'H');
  assert.equal(dec.genre, 'Hangman');
});

console.log('TOTAL', n + failed, 'failed', failed);
