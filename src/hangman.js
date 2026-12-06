// Hangman Cipher — pure game logic and command replies. No DOM.
import { PREVIEW_TITLE, normalizeMessage, previewTokens, tokensFromMessage } from './core.js';

export const HANGMAN_LIVES = 5;
export const DEFAULT_MESSAGE = PREVIEW_TITLE; // THE MIDNIGHT TRAIN TO GEORGIA

export const START_REPLY = `Hangman mode activated for ${DEFAULT_MESSAGE}. 5 lives. Tap a letter or type it.`;
export const NEW_GAME_REPLY = 'New Hangman game started. 5 lives.';

export function normalizePuzzle(msg) {
  const s = normalizeMessage(msg || DEFAULT_MESSAGE);
  return s || DEFAULT_MESSAGE;
}

export function uniqueLetters(secret) {
  return [...new Set([...secret].filter((c) => /[A-Z0-9]/.test(c)))];
}

export function createGame(message = DEFAULT_MESSAGE, { preview = false } = {}) {
  const secret = normalizePuzzle(message);
  const isPreview = preview || secret === DEFAULT_MESSAGE;
  return {
    secret,
    preview: isPreview,
    lives: HANGMAN_LIVES,
    guessed: [],
    status: 'playing', // playing | won | lost | gaveup
    last: '',
  };
}

export function isRevealed(game, ch) {
  if (ch === ' ' || ch === '') return true;
  if (game.status !== 'playing') return true;
  return game.guessed.includes(ch);
}

export function pattern(game) {
  return [...game.secret].map((c) => (c === ' ' ? ' ' : isRevealed(game, c) ? c : '_')).join(' ');
}

export function maskedLabel(raw, game) {
  return [...String(raw || '')].map((c) => (c === ' ' ? ' ' : isRevealed(game, c) ? c : '_')).join('');
}

export function hangmanTokens(game) {
  const toks = game.preview ? previewTokens() : tokensFromMessage(game.secret);
  return toks.map((t) => {
    const raw = t.lbl || (t.midi < 0 ? ' ' : '');
    const revealed = [...raw].every((c) => c === ' ' || c === '' || isRevealed(game, c));
    return { midi: t.midi, lbl: maskedLabel(raw, game), raw, revealed };
  });
}

export function statusReply(game) {
  if (!game) return 'No Hangman game yet. Type Hangman Cipher.';
  return `${game.lives} lives left. ${game.guessed.length} letters guessed. Current: ${pattern(game)}`;
}

export function livesReply(game) {
  if (!game) return 'No Hangman game yet. Type Hangman Cipher.';
  return `${game.lives} lives left.`;
}

export function winReply(game) {
  if (!game) return 'No Hangman game yet. Type Hangman Cipher.';
  if (game.status === 'won') return `You win! Full message: ${game.secret}`;
  return statusReply(game);
}

export function loseReply(game) {
  if (!game) return 'No Hangman game yet. Type Hangman Cipher.';
  if (game.status === 'lost') return `No lives left. Full message: ${game.secret}`;
  return statusReply(game);
}

export function giveUp(game) {
  if (!game) return { game: null, reply: 'No Hangman game yet. Type Hangman Cipher.' };
  const next = { ...game, status: 'gaveup', guessed: [...game.guessed] };
  return { game: next, reply: `You gave up. Full message: ${next.secret}` };
}

export function restartGame(game) {
  const src = game && game.secret ? game : createGame(DEFAULT_MESSAGE, { preview: true });
  return { game: createGame(src.secret, { preview: src.preview }), reply: NEW_GAME_REPLY };
}

export function startDefault() {
  return { game: createGame(DEFAULT_MESSAGE, { preview: true }), reply: START_REPLY };
}

export function startWithMessage(message, { preview = false } = {}) {
  const game = createGame(message, { preview });
  if (game.secret === DEFAULT_MESSAGE) return { game, reply: START_REPLY };
  return { game, reply: `Hangman mode activated for ${game.secret}. 5 lives. Tap a letter or type it.` };
}

export function guessLetter(game, raw) {
  const L = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 1);
  if (!L) return { game, reply: 'Guess a letter, like Guess A.', kind: 'need-letter' };
  const cur = game && game.secret ? game : createGame(DEFAULT_MESSAGE, { preview: true });
  if (cur.status !== 'playing') {
    const reply = cur.status === 'won' ? winReply(cur) : cur.status === 'lost' ? loseReply(cur) : `You gave up. Full message: ${cur.secret}`;
    return { game: cur, reply, kind: cur.status };
  }
  if (cur.guessed.includes(L)) return { game: cur, reply: `Already guessed ${L}.`, kind: 'repeat' };
  const guessed = [...cur.guessed, L];
  const hit = cur.secret.includes(L);
  if (hit) {
    const next = { ...cur, guessed, last: L };
    const won = uniqueLetters(next.secret).every((c) => next.guessed.includes(c));
    if (won) {
      next.status = 'won';
      return { game: next, reply: `You win! Full message: ${next.secret}`, kind: 'win' };
    }
    return { game: next, reply: `Correct! ${L} highlighted.`, kind: 'right' };
  }
  const lives = cur.lives - 1;
  const next = { ...cur, guessed, lives, last: L };
  if (lives <= 0) {
    next.lives = 0;
    next.status = 'lost';
    return { game: next, reply: `No lives left. Full message: ${next.secret}`, kind: 'lose' };
  }
  return { game: next, reply: `Wrong! ${lives} lives left.`, kind: 'wrong' };
}

/** Apply a hangman command to mutable bag `{ game }`. Returns { reply, game }. */
export function handleHangmanCommand(cmd, arg, bag = {}) {
  if (cmd === 'hangman') {
    const r = startDefault(); bag.game = r.game; return r;
  }
  if (cmd === 'hangman-new') {
    const r = restartGame(bag.game); bag.game = r.game; return r;
  }
  if (cmd === 'hangman-guess') {
    const r = guessLetter(bag.game, arg); bag.game = r.game; return r;
  }
  if (cmd === 'hangman-giveup') {
    const r = giveUp(bag.game); if (r.game) bag.game = r.game; return r;
  }
  if (cmd === 'hangman-status') return { game: bag.game, reply: statusReply(bag.game) };
  if (cmd === 'hangman-lives') return { game: bag.game, reply: livesReply(bag.game) };
  if (cmd === 'hangman-win') return { game: bag.game, reply: winReply(bag.game) };
  if (cmd === 'hangman-lose') return { game: bag.game, reply: loseReply(bag.game) };
  return { game: bag.game, reply: null };
}

export const HANGMAN_CMDS = new Set([
  'hangman', 'hangman-new', 'hangman-guess', 'hangman-giveup',
  'hangman-status', 'hangman-lives', 'hangman-win', 'hangman-lose',
]);
