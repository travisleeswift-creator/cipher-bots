// Shared scripted replies for CipherBot and any hook that speaks the V.2 command list.
import { parseCommand, PREVIEW_TITLE, STATES } from './core.js';
import { HANGMAN_CMDS, handleHangmanCommand } from './hangman.js';

const EXACT = {
  'preview-title': PREVIEW_TITLE,
  ready: 'CipherSync V.2 ready. Recording + multi-user sync enabled.',
  record: 'Recording started. Play the track, tap Stop when done. Letters will appear automatically.',
  stop: 'Recording stopped. Encrypted code generated. Tap Share to send.',
  share: 'Link sent. All team members see the same letters appear at the same time.',
  play: 'Playing full MIDI…',
  listen: 'Full track playing. Letters visible instantly.',
  copy: 'Code copied to clipboard. Paste to team.',
  new: 'Ready for new track. Tap Record or paste code.',
  mute: 'Audio muted.',
  unmute: 'Audio unmuted.',
  export: 'MIDI file ready. Send to anyone.',
  import: 'Imported. Playing now.',
  single: 'Single-user mode. No sync.',
  clear: 'App screen cleared.',
  reload: 'App reloaded. Mapping restored.',
  about: 'CipherSync V.2 — Music-only secret messaging. Version 2.0',
  version: '2.0',
  update: 'Updating… Mapping updated.',
  bug: 'Bug logged. Thank you.',
  feedback: 'Feedback received.',
  sendall: 'Message sent to entire team.',
  group: 'Group mode activated. Everyone sees same thing.',
  private: 'Private mode. Only you see message.',
  dark: 'Dark mode enabled.',
  light: 'Light mode enabled.',
  hc: 'High contrast enabled.',
  normal: 'Normal theme restored.',
  'rec-on': 'Recording feature unlocked.',
  'rec-off': 'Recording disabled.',
  'sync-on': 'Multi-user sync enabled.',
  'sync-off': 'Sync disabled.',
  save: 'Song saved to library.',
  load: 'Song loaded.',
  delete: 'Song deleted.',
  rename: 'Song renamed.',
  logout: 'Logged out. App ready for new session.',
};

export function scriptedReply(text, ctx = {}) {
  const parsed = parseCommand(text);
  const { cmd, arg } = parsed;
  let reply;
  if (HANGMAN_CMDS.has(cmd)) {
    if (!ctx.hangman || typeof ctx.hangman !== 'object') ctx.hangman = {};
    const r = handleHangmanCommand(cmd, arg, ctx.hangman);
    return { cmd, arg, reply: r.reply, auto: true, hangman: r.game };
  }
  if (cmd === 'other') reply = 'Paste code or tap Record?';
  else if (cmd === 'volume') reply = `Volume set to ${arg}%.`;
  else if (cmd === 'help') {
    const i = Math.max(0, Math.min(4, ctx.screen | 0));
    const [n, d] = STATES[i];
    reply = `STATE ${i + 1}: ${n} — ${d}`;
  } else if (cmd === 'library') {
    const list = ctx.library && ctx.library.length ? ctx.library.join(', ') : 'none yet';
    reply = ('Saved songs: ' + list).slice(0, 79);
  } else if (cmd === 'settings') {
    const mute = ctx.mute ? 'Muted' : 'Unmuted';
    const vol = ctx.volume ?? 80;
    const sync = ctx.sync === false ? 'OFF' : 'ON';
    reply = `${mute}. Volume ${vol}%. Multi-user sync ${sync}.`;
  } else if (cmd === 'full') reply = ctx.msg || ctx.title || PREVIEW_TITLE;
  else if (cmd === 'preview') reply = ('Preview: ' + (ctx.msg || PREVIEW_TITLE)).slice(0, 79);
  else if (cmd === 'syncstatus') {
    const p = ctx.people ?? ctx.online ?? 0, b = ctx.bots ?? 0;
    if (b) reply = `${p} ${p === 1 ? 'person' : 'people'}, ${b} bot${b === 1 ? '' : 's'} online. Message synced.`;
    else reply = `${p} team member${p === 1 ? '' : 's'} online. Message synced.`;
  } else if (cmd === 'sendto' && !arg) reply = 'Username or "all"?';
  else if (cmd === 'sendto') reply = arg.toLowerCase() === 'all' ? 'Message sent to entire team.' : `Message sent to ${arg}.`;
  else if (cmd === 'search') reply = ctx.search || 'No songs match.';
  else if (cmd === 'genre' || cmd === 'artist') reply = 'Filter applied.';
  else if (cmd === 'login') reply = `Logged in as ${arg || ctx.name || 'team member'}. Ready.`;
  else if (EXACT[cmd]) reply = EXACT[cmd];
  else reply = 'Paste code or tap Record?';
  return { cmd, arg, reply, auto: cmd !== 'other' };
}

export function shouldAutoReply(incoming, meta = {}) {
  if (meta.bot) return false; // never auto-reply to another bot (prevents loops)
  if (meta.own) return false;
  const { auto, cmd } = scriptedReply(incoming, {});
  return auto && cmd !== 'preview-title'; // title is also a reply string; skip to avoid ping-pong
}
