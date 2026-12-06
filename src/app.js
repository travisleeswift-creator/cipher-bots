import * as C from './core.js';
import { createCipherBot } from '../bots/cipherbot.mjs';
import * as HM from './hangman.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LS = 'cipherbots.v1';
const load = () => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; } };
const saved = load();
const S = {
  screen: 0, song: { title: C.PREVIEW_TITLE, artist: 'CipherSync', genre: 'Music only', msg: C.PREVIEW_TITLE, preview: true, id: null },
  code: '', codeSig: '', recording: false, playing: false, full: false, active: -1, micOn: false, now: '',
  pass: '', log: [], online: 0, people: 0, botsOnline: 0, names: [], members: [], syncOk: null, since: 0, degraded: false, pending: [], pendingAsk: null, asking: false,
  deviceId: saved.deviceId || crypto.randomUUID().replace(/-/g, '').slice(0, 16),
  st: Object.assign({ mute: false, volume: 80, sync: true, mode: 'group', theme: 'dark', recEnabled: true, name: '', room: '', bugs: [], feedback: [], setupDone: false, ownerKey: '', ownerRoom: '' }, saved.st || {}),
  lib: saved.lib || [], filter: { q: '', genre: '', artist: '' }, loggedIn: true,
  feed: [], bots: [], fromBot: false, fromName: '', inBots: [], wiz: 1, wizJoin: false, addingBot: false, joinPublished: false,
  hangmanOpen: false, hangman: null, hangmanBag: { game: null }, hangmanTogether: false,
};
const persist = () => localStorage.setItem(LS, JSON.stringify({ deviceId: S.deviceId, st: S.st, lib: S.lib }));
const myName = () => S.st.name || 'Me';
const isOwner = () => !!(S.st.room && S.st.ownerKey && S.st.ownerRoom === S.st.room);
const inviteUrl = () => location.origin + '/#pair=' + S.st.room;
function onlineLabel() {
  const p = S.people, b = S.botsOnline;
  if (!S.st.room) return 'No team yet';
  if (b) return `${p} ${p === 1 ? 'person' : 'people'}, ${b} bot${b === 1 ? '' : 's'} online`;
  return `${p} ${p === 1 ? 'person' : 'people'} online`;
}
function newToken(prefix) {
  const b = crypto.getRandomValues(new Uint8Array(32));
  let s = ''; for (const x of b) s += String.fromCharCode(x);
  return prefix + btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function suggestPass() {
  const a = ['orange', 'cosmic', 'silent', 'tidal', 'amber', 'copper', 'velvet', 'north'];
  const b = ['river', 'harbor', 'lantern', 'anchor', 'coral', 'comet', 'beacon', 'forge'];
  const r = crypto.getRandomValues(new Uint8Array(2));
  return `${a[r[0] % a.length]}-${b[r[1] % b.length]}-${(r[0] * 13 + r[1]) % 90 + 10}`;
}
function applyPresence(r) {
  S.people = r.people ?? (r.members ? r.members.filter((m) => !m.bot).length : r.online || 0);
  S.botsOnline = r.bots ?? (r.members ? r.members.filter((m) => m.bot).length : 0);
  S.online = r.online ?? (S.people + S.botsOnline);
  S.members = r.members || [];
  S.names = r.names || S.members.map((m) => m.name).filter(Boolean);
  S.degraded = !!r.degraded;
}
const tokens = () => (S.hangmanOpen && S.hangman ? HM.hangmanTokens(S.hangman) : C.songTokens(S.song));
const sig = () => [S.song.title, S.song.msg, S.song.preview, S.song.artist, S.song.genre].join('|');

// ---------- reply log
function reply(text, user) {
  if (user) S.log.push({ t: user, u: 1 });
  if (text != null) S.log.push({ t: text });
  S.log = S.log.slice(-12); renderLog();
}
function renderLog() { $('#log').innerHTML = S.log.slice(-3).map((l) => `<div class="${l.u ? 'u' : ''}">${l.u ? '› ' : ''}${esc(l.t)}</div>`).join(''); }

// ---------- audio
let actx = null, master = null;
function audio() {
  if (!actx) { actx = new (window.AudioContext || window.webkitAudioContext)(); master = actx.createGain(); master.connect(actx.destination); applyVol(); }
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
function applyVol() { if (master) master.gain.value = S.st.mute ? 0 : Math.pow(S.st.volume / 100, 1.6) * 0.8; }
function tone(midi, dur = 0.38) {
  if (midi < 0) return; const a = audio(), t = a.currentTime, f = C.freq(midi);
  const g = a.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.5, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0008, t + dur + 0.25);
  g.connect(master);
  for (const [type, mul, vol] of [['triangle', 1, 0.7], ['sine', 2, 0.25], ['sine', 3, 0.08]]) { const o = a.createOscillator(); o.type = type; o.frequency.value = f * mul; const gg = a.createGain(); gg.gain.value = vol; o.connect(gg); gg.connect(g); o.start(t); o.stop(t + dur + 0.3); }
}
const STEP_MS = 400; let playTimer = null, playRun = 0;
function stopPlay() { playRun++; clearTimeout(playTimer); S.playing = false; setActive(-1); if (S.screen === 1) syncPlayButtons(); }
function play({ maxMs = Infinity, revealAll = false } = {}) {
  stopPlay(); const toks = tokens(); if (!toks.length) return false;
  if (S.screen !== 1) go(1);
  const run = ++playRun; S.playing = true; syncPlayButtons();
  document.querySelectorAll('#staff .lt').forEach((e) => e.classList.toggle('show', revealAll));
  let i = 0; const t0 = performance.now(); audio();
  const step = () => {
    if (run !== playRun) return;
    if (i >= toks.length || performance.now() - t0 >= maxMs) { S.playing = false; setActive(-1); syncPlayButtons(); document.querySelectorAll('#staff .lt').forEach((e, k) => e.classList.toggle('show', k < i || revealAll || maxMs === Infinity)); return; }
    const t = toks[i]; setActive(i); revealLetter(i); if (!(S.hangmanOpen && t.revealed === false)) tone(t.midi); i++; playTimer = setTimeout(step, STEP_MS);
  };
  step(); return true;
}
function setActive(i) {
  S.active = i; document.querySelectorAll('#staff g.n').forEach((g) => g.classList.toggle('act', Number(g.dataset.i) === i));
  const t = tokens()[i]; const el = $('#now'); if (el) el.textContent = i < 0 ? '' : (t.midi < 0 ? 'Rest' : `Note ${C.noteName(t.midi)} · letter under the note`);
  if (i >= 0) { const g = document.querySelector(`#staff g.n[data-i="${i}"]`); const w = $('#staffwrap'); if (g && w) w.scrollTo({ left: Math.max(0, 20 + i * 38 - w.clientWidth / 2), behavior: 'smooth' }); }
}
function revealLetter(i) { const e = document.querySelector(`#staff .lt[data-i="${i}"]`); if (e) e.classList.add('show'); }

// ---------- staff (grand staff, fixed mapping)
const Y_E4 = 130, H = 6, XS = 38;
const ys = (step) => Y_E4 - (step - 30) * H;
function staffSvg(toks, revealAll = true) {
  const w = 40 + Math.max(toks.length, 8) * XS, hh = 292; let o = `<svg id="staff" width="${w}" height="${hh}" viewBox="0 0 ${w} ${hh}" role="img" aria-label="Music staff">`;
  for (const base of [30, 18]) for (let k = 0; k < 5; k++) { const y = ys(base + k * 2); o += `<line class="ln" x1="6" x2="${w - 6}" y1="${y}" y2="${y}"/>`; }
  o += `<text class="lbl" x="8" y="${ys(41)}">TREBLE</text><text class="lbl" x="8" y="${ys(17) + 30}">BASS</text>`;
  toks.forEach((t, i) => {
    const x = 34 + i * XS; o += `<g class="n" data-i="${i}">`;
    if (t.midi < 0) { o += `<line class="rest" x1="${x - 6}" x2="${x + 6}" y1="${ys(34)}" y2="${ys(34)}"/><text class="lt${revealAll ? ' show' : ''}" data-i="${i}" x="${x}" y="276">␣</text>`; }
    else {
      const step = C.staffStep(t.midi), y = ys(step);
      if (step >= 40) for (let s = 40; s <= step; s += 2) o += `<line class="led" x1="${x - 11}" x2="${x + 11}" y1="${ys(s)}" y2="${ys(s)}"/>`;
      if (step <= 16) for (let s = 16; s >= step; s -= 2) o += `<line class="led" x1="${x - 11}" x2="${x + 11}" y1="${ys(s)}" y2="${ys(s)}"/>`;
      if (step === 28) o += `<line class="led" x1="${x - 11}" x2="${x + 11}" y1="${ys(28)}" y2="${ys(28)}"/>`;
      if (C.isSharp(t.midi)) o += `<text class="sh" x="${x - 20}" y="${y + 5}">♯</text>`;
      const up = step < 34 && !(step >= 28 && step <= 29 ? false : false);
      o += up ? `<line class="stem" x1="${x + 6}" x2="${x + 6}" y1="${y}" y2="${y - 28}"/>` : `<line class="stem" x1="${x - 6}" x2="${x - 6}" y1="${y}" y2="${y + 28}"/>`;
      o += `<ellipse class="nh" cx="${x}" cy="${y}" rx="7.5" ry="5.2" transform="rotate(-18 ${x} ${y})"/>`;
      o += `<text class="lt${revealAll ? ' show' : ''}" data-i="${i}" x="${x}" y="276">${esc(t.lbl.trim() || '·')}</text>`;
    }
    o += `</g>`;
  });
  return o + '</svg>';
}

// ---------- header, tabs
const TABS = [
  ['Home', '<path d="M3 11l9-8 9 8v10h-6v-6H9v6H3z"/>'], ['Play', '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>'],
  ['Share', '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 10.7l6.8-4.4M8.6 13.3l6.8 4.4"/>'],
  ['Library', '<path d="M4 4h4v16H4zM10 4h4v16h-4zM16 6l4-1 3 15-4 1z"/>'], ['Settings', '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>'],
];
const LOGO = '<svg class="logo" viewBox="0 0 512 512"><use href="/icon.svg#x"/></svg>';
function syncLine() {
  if (!S.st.room) return `<span class="dot"></span>Sync ${S.st.sync && S.st.mode === 'group' ? 'on · no team' : 'off'}`;
  const active = syncActive(); const dot = !active ? '' : S.syncOk === false ? 'warn' : 'on';
  return `<span class="dot ${dot}"></span>${active ? `Room ${esc(S.st.room.slice(0, 4))}… · ${esc(onlineLabel())}` : 'Sync off'}`;
}
function renderTop() {
  $('#top').innerHTML = `<img class="logo" src="/icon.svg" alt="" width="34" height="34"><div class="t"><div class="state">STATE ${S.screen + 1} · ${C.STATES[S.screen][0]}</div><div class="song">${esc(S.song.title)}</div></div><div class="sync">${syncLine()}<br>${esc(myName())}${S.loggedIn ? '' : ' (logged out)'}</div>`;
}
function renderTabs() {
  $('#tabs').innerHTML = TABS.map((t, i) => `<button data-go="${i}" class="${i === S.screen ? 'cur' : ''}" aria-label="${t[0]}"><svg viewBox="0 0 24 24">${t[1]}</svg>${t[0]}</button>`).join('');
}
function go(i) { S.screen = i; if (i === 4 && isOwner()) loadBots().then(() => { if (S.screen === 4) render(); }); render(); }

// ---------- screens
const JELLY = '<svg viewBox="0 0 140 160" aria-hidden="true"><defs><radialGradient id="jg" cx="50%" cy="35%" r="65%"><stop offset="0" stop-color="#FF9A3D"/><stop offset="1" stop-color="#FF7A00"/></radialGradient></defs><path d="M20 80C20 40 42 14 70 14s50 26 50 66c0 6-3 9-8 9-6 0-8-5-14-5s-8 5-16 5-10-5-16-5-8 5-16 5-10-5-16-5-8 5-14 5c-5 0-6-3-6-9z" fill="url(#jg)"/><g fill="none" stroke="#4DA3FF" stroke-width="5" stroke-linecap="round"><path d="M44 92c-6 18 6 26 0 44"/><path d="M60 92c-6 22 6 30 0 54"/><path d="M80 92c6 22-6 30 0 54"/><path d="M96 92c6 18-6 26 0 44"/></g><g stroke="#1A1A1A" stroke-width="3.5" stroke-linecap="round"><path d="M52 66h36M52 58h36M52 50h36"/></g><ellipse cx="62" cy="58" rx="5" ry="3.6" fill="#1A1A1A"/><ellipse cx="80" cy="50" rx="5" ry="3.6" fill="#1A1A1A"/></svg>';
function btn(act, label, cls = '', extra = '') { return `<button data-act="${act}" class="${cls}" ${extra}>${label}</button>`; }
const syncOnOff = () => (S.st.sync && S.st.mode === 'group' ? 'ON' : 'OFF');

const CHIP_GROUPS = [
  ['Home', [
    ['Play', 'Play the song. Letters appear under the notes.'],
    ['Record', 'Start a new message.'],
    ['Share', 'Send the encrypted link to the team.'],
    ['Help', 'Show which screen you are on.'],
    ['Hangman Cipher', 'Play Hangman with letters under the notes. 5 lives.'],
    ['Sync Status', 'How many people and bots are in the room.'],
  ]],
  ['Play', [
    ['Record', 'Start capturing taps or the mic.'],
    ['Stop', 'Finish and make an encrypted code.'],
    ['Play', 'Play the notes with letters underneath.'],
    ['Listen', 'Play with every letter already visible.'],
    ['Preview Only', 'Play the first 10 seconds.'],
    ['Full Message', 'Show the whole decoded message.'],
    ['New Song', 'Clear the staff and start again.'],
    ['Hangman Cipher', 'Play Hangman with letters under the notes. 5 lives.'],
    ['New Hangman Game', 'Start this Hangman puzzle again with 5 lives.'],
    ['Give Up', 'End Hangman and show the full message.'],
    ['Status', 'Lives left, letters guessed, and the current pattern.'],
    ['Lives Left', 'How many Hangman lives remain.'],
  ]],
  ['Share', [
    ['Share', 'Send the link to the team.'],
    ['Copy Code', 'Copy the encrypted code.'],
    ['Export MIDI', 'Download a .mid file.'],
    ['Import MIDI', 'Open a .mid file.'],
    ['Send to All', 'Post the code to the room.'],
  ]],
  ['Library', [
    ['Save Song', 'Keep this song on this phone.'],
    ['Library', 'List the songs saved here.'],
    ['Search Library', 'Find a saved song.'],
  ]],
  ['Settings', [
    ['Mute', 'Turn the sound off.'],
    ['Unmute', 'Turn the sound on.'],
    ['Dark Mode', 'Dark theme.'],
    ['Light Mode', 'Light theme.'],
    ['High Contrast', 'High-contrast theme.'],
    ['Enable Sync', 'Share live with the room.'],
    ['Disable Sync', 'Keep messages on this phone.'],
    ['Logout', 'Clear the passphrase from memory.'],
  ]],
];
function chipsBlock(i) {
  const [title, list] = CHIP_GROUPS[i];
  return `<div class="card"><h3>Commands · ${title}</h3><div class="small">Tap one. Or type it in the bar below.</div><div class="chips">${list.map(([c, d]) => `<button class="chip" data-runcmd="${esc(c)}"><b>${esc(c)}</b><small>${esc(d)}</small></button>`).join('')}<button class="chip chip-more" data-act="all-cmds"><b>All commands</b><small>Every command, grouped by screen.</small></button></div></div>`;
}
function allCmdsModal() {
  modal(`<h2>All commands</h2><div class="small">Tap a command to run it. You can also type it in the bar.</div>${CHIP_GROUPS.map(([t, list], i) => `<h3 style="margin:14px 0 6px;font:600 13px 'Space Grotesk';color:var(--acc2);letter-spacing:.1em;text-transform:uppercase">State ${i + 1} · ${esc(t)}</h3><div class="chips">${list.map(([c, d]) => `<button class="chip" data-runcmd="${esc(c)}"><b>${esc(c)}</b><small>${esc(d)}</small></button>`).join('')}</div>`).join('')}<div class="row" style="margin-top:12px"><button class="pri" data-m="ok">Close</button></div>`);
  $('#modal').onclick = (e) => {
    const c = e.target.closest('[data-runcmd]');
    if (c) { closeModal(); run(c.dataset.runcmd); return; }
    if (e.target.closest('[data-m]') || e.target.id === 'modal') closeModal();
  };
}
function pairCard() {
  if (!S.st.room) {
    return `<div class="card"><h3>Pair account</h3><div class="small">Create a team room, or join one with a room id. The passphrase is shared separately — it is never in the link.</div>
    <div class="row">${btn('create-team', 'Create team', 'pri')}</div>
    <div class="field"><label>Join with a room id</label><div class="row"><input type="text" id="joinid" placeholder="10-character room id" maxlength="10" autocapitalize="off">${btn('join-team', 'Pair')}</div></div></div>`;
  }
  return `<div class="card"><h3>Pair account</h3>
  <div class="banner">Room <b>${esc(S.st.room)}</b><br><span class="small">${esc(onlineLabel())}. People last seen in 30 seconds; bots in 90 seconds.</span></div>
  <div class="steps">
    <p>Send this invite link. It has the room id only — no passphrase.</p>
    <p>Tell the other person the passphrase yourself, not in the link.</p>
    <p>They open the link, enter the passphrase, and you both see the same letters at the same time.</p>
  </div>
  <textarea class="code" readonly style="height:56px" id="invitebox">${esc(inviteUrl())}</textarea>
  <div class="row">${btn('copy-invite', 'Copy invite link', 'pri')}${btn('leave', 'Leave team')}</div></div>`;
}
function botCard() {
  const running = S.inBots.map((b) => b.name).join(', ');
  const list = (S.bots || []).map((b) => {
    const on = S.inBots.some((x) => x.id === b.id);
    return `<div class="song-item" data-id="${esc(b.id)}"><div class="nm2"><span class="badge">BOT</span><b>${esc(b.name)}</b><div class="small">${on ? 'Running on this phone' : 'Key issued'}</div></div>${btn('revoke-bot', 'Revoke')}</div>`;
  }).join('');
  if (!S.st.room) return '';
  if (!isOwner()) return `<div class="card"><h3>Cipher bots</h3><div class="small">Only the person who created this room can add a bot. Ask them, or create your own team.</div></div>`;
  return `<div class="card"><h3>Cipher bots</h3>
  <div class="small">A CipherBot sits in this room, opens the same encrypted codes, and can talk to other bots. One tap starts one on this phone. You do not need to run a script.</div>
  <div class="row">${btn('add-bot', S.addingBot ? 'Starting…' : 'Add CipherBot', 'pri', S.addingBot ? 'disabled' : '')}${S.inBots.length ? btn('stop-bots', 'Stop bots on this phone') : ''}</div>
  ${running ? `<div class="small" style="margin-top:6px">Running here: ${esc(running)}</div>` : ''}
  ${list || '<div class="small" style="margin-top:8px">No bots yet.</div>'}</div>`;
}


function screenHome() {
  return `<div class="hero">${JELLY}<div class="big">${esc(S.song.title)}</div><div class="sub">Music-only secret messaging · V.2</div></div>
  <div class="row">${btn('record', 'Record', 'pri')}${btn('play', 'Play')}${btn('share', 'Share')}</div>
  <div class="row">${btn('hangman', 'Hangman Cipher', 'pri')}${btn('go-3', 'Library')}${btn('go-4', 'Settings')}${btn('help', 'Help')}</div>
  <div class="card"><h3>Team room</h3>${S.st.room ? `<div>Room <b>${esc(S.st.room)}</b></div><div class="small">${syncActive() ? `${esc(onlineLabel())}${S.members.length ? '. ' + S.members.map((m) => (m.bot ? 'BOT ' : '') + m.name).filter((n) => n.trim() !== 'BOT').join(', ') : ''}.` : 'Sync is off.'}</div><div class="row">${btn('copy-invite', 'Pair account')}${btn('go-4', 'Settings')}</div>` : `<div class="small">No team yet. Open Settings or the setup steps to create or join a room.</div>`}</div>
  ${S.feed.length ? `<div class="card"><h3>Team feed</h3><ul class="feed">${S.feed.slice(0, 8).map((f) => `<li>${f.bot ? '<span class="badge">BOT</span>' : ''}<span>${esc(f.from || 'team')} · ${esc(f.title || 'New message')}</span><span class="when">${esc(f.when || '')}</span></li>`).join('')}</ul></div>` : ''}
  <div class="card"><h3>How it works</h3><div class="small">Type or play a message. Stop makes an encrypted code. Your team opens it with the same passphrase and sees the letters under the notes.</div></div>`;
}
function screenPlay() {
  const keys = C.LETTER_MIDI.map((m) => `<button data-key="${m}" class="${C.isSharp(m) ? 'blk' : ''}">${C.noteName(m).replace('#', '♯')}</button>`).join('');
  const dkeys = C.DIGIT_MIDI.map((m) => `<button data-key="${m}" class="blk">${C.noteName(m).replace('#', '♯')}<small>low</small></button>`).join('');
  const asHangman = S.song && S.song.msg ? `<div class="row">${btn('hangman-current', 'Play as Hangman')}</div>` : '';
  if (S.hangmanOpen && S.hangman) return hangmanScreen();
  return `${S.fromName ? `<div class="frombot">${S.fromBot ? '<span class="badge">BOT</span>' : ''}From ${esc(S.fromName)}</div>` : ''}
  <div class="row">${btn('hangman', 'Hangman Cipher', 'pri')}</div>
  ${asHangman}
  <div id="staffwrap">${staffSvg(tokens())}</div>
  <div class="now" id="now"></div>
  <div class="row" id="playbtns"></div>
  <div class="row">${btn('full', S.full ? 'Hide Full Message' : 'Full Message', S.full ? 'on' : '')}${btn('mic', S.micOn ? 'Mic: listening' : 'Mic (experimental)', S.micOn ? 'on' : '', S.recording ? '' : 'disabled')}</div>
  ${S.full ? `<div class="fullmsg">${esc(S.song.preview ? C.PREVIEW_TITLE : S.song.msg) || '—'}</div>` : ''}
  <div class="card"><h3>Write a message</h3><div class="row"><input type="text" id="compose" maxlength="140" placeholder="Type, then Make notes" autocomplete="off">${btn('compose', 'Make notes', 'pri')}</div><div class="small">Letters A–Z, digits 0–9 and spaces. Anything else is dropped.</div></div>
  <div class="card"><h3>Tap keyboard ${S.recording ? '· recording' : ''}</h3><div class="small">${S.recording ? 'Each tap adds that note to the message.' : 'Practice mode: taps only play sounds. Press Record to capture.'}</div>
  <div class="keys">${keys}</div><div class="keys">${dkeys}${btn('rest', 'Rest', '', '')}${btn('back', '⌫')}</div><div class="small">Desktop keys: Z–M, A–L, Q–P play the 26 notes upward; 1–0 low digit notes; Space adds a rest.</div></div>`;
}
function hangmanScreen() {
  const g = S.hangman;
  const over = g.status !== 'playing';
  const pat = HM.pattern(g);
  const hearts = Array.from({ length: HM.HANGMAN_LIVES }, (_, i) => `<span class="hm-life${i < g.lives ? ' on' : ''}" aria-hidden="true"></span>`).join('');
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const keys = [...letters].map((L) => {
    const used = g.guessed.includes(L);
    const hit = used && g.secret.includes(L);
    const cls = used ? (hit ? 'on' : 'miss') + (g.last === L ? ' last' : '') : '';
    return `<button data-hm="${L}" class="${cls}" ${used || over ? 'disabled' : ''} aria-label="Guess ${L}">${L}</button>`;
  }).join('');
  const digitsNeeded = /[0-9]/.test(g.secret);
  const dkeys = digitsNeeded ? '<div class="hm-keys">' + [...'0123456789'].map((L) => {
    const used = g.guessed.includes(L);
    const hit = used && g.secret.includes(L);
    const cls = used ? (hit ? 'on' : 'miss') + (g.last === L ? ' last' : '') : '';
    return `<button data-hm="${L}" class="${cls}" ${used || over ? 'disabled' : ''}>${L}</button>`;
  }).join('') + '</div>' : '';
  const banner = g.status === 'won' ? `<div class="hm-banner win">You win! Full message: ${esc(g.secret)}</div>`
    : g.status === 'lost' ? `<div class="hm-banner lose">No lives left. Full message: ${esc(g.secret)}</div>`
    : g.status === 'gaveup' ? `<div class="hm-banner lose">You gave up. Full message: ${esc(g.secret)}</div>` : '';
  const together = syncActive() ? `<div class="sw"><span>Play together</span>${btn('hangman-together', S.hangmanTogether ? 'On' : 'Off', S.hangmanTogether ? 'on' : '')}</div>
    <div class="small">When on, guesses are sent to the room as encrypted codes so a paired account sees the same letters. Default is off.</div>` : '';
  return `<div class="card hm-card"><h3>Hangman Cipher</h3>
    <div class="hm-lives" aria-label="${g.lives} lives left">${hearts}<span class="hm-lives-n">${g.lives} lives left</span></div>
    <div class="hm-pattern" id="hm-pattern">${esc(pat)}</div>
    ${banner}
    <div class="row">${btn('hangman-play', 'Play melody')}${btn('hangman-new', 'New Hangman Game')}${btn('hangman-giveup', 'Give Up')}${btn('hangman-close', 'Close')}</div>
    ${together}
    <div class="small">Tap a letter or type it on the keyboard. Spaces are already shown. Only notes with revealed letters play a sound.</div>
  </div>
  <div class="card"><h3>Guess a letter</h3><div class="hm-keys" id="hm-keys">${keys}</div>${dkeys}</div>
  <div id="staffwrap">${staffSvg(tokens(), true)}</div>
  <div class="now" id="now"></div>`;
}
function syncPlayButtons() {
  const el = $('#playbtns'); if (!el) return;
  el.innerHTML = (S.recording ? btn('stop', 'Stop', 'rec') : btn('record', 'Record', 'pri')) + (S.playing ? btn('stopplay', 'Pause') : btn('play', 'Play')) + btn('preview', 'Preview Only');
}
function screenShare() {
  const have = S.code && S.codeSig === sig();
  return `<div class="card"><h3>Send to the team</h3><div class="small">The message never leaves as plain text. Only the encrypted code or link is shared.</div>
  <div class="row">${btn('share', 'Share', 'pri')}${btn('copy', 'Copy Code')}${btn('export', 'Export MIDI')}</div>
  <div class="row">${btn('sendall', 'Send to All')}${btn('sendto', 'Send to Specific User')}${btn('import', 'Import MIDI')}</div></div>
  <div class="card"><h3>Code</h3>${have ? `<textarea class="code" readonly id="codebox" aria-label="Encrypted code">${esc(S.code)}</textarea><div class="small">AES-GCM 256. Opens only with your team passphrase.</div>` : `<div class="small">No code yet. Press Stop after recording, or Copy Code to make one for the current song.</div>${btn('mkcode', 'Make code', 'pri')}`}</div>
  <div class="card"><h3>Open a code or link</h3><textarea class="code" id="pastebox" placeholder="Paste code or link" aria-label="Paste code"></textarea><div class="row">${btn('open', 'Open', 'pri')}</div></div>`;
}
function filteredLib() {
  const q = S.filter.q.toLowerCase();
  return S.lib.filter((s) => (!q || (s.title + ' ' + s.artist + ' ' + s.genre).toLowerCase().includes(q)) && (!S.filter.genre || s.genre.toLowerCase().includes(S.filter.genre.toLowerCase())) && (!S.filter.artist || s.artist.toLowerCase().includes(S.filter.artist.toLowerCase())));
}
function screenLibrary() {
  const list = filteredLib();
  return `<div class="card"><h3>Library</h3><div class="row">${btn('save', 'Save current song', 'pri')}${btn('new', 'New Song')}</div>
  <div class="field"><label>Search</label><input type="text" id="fq" value="${esc(S.filter.q)}" placeholder="Title, artist or genre"></div>
  <div class="row"><input type="text" id="fg" value="${esc(S.filter.genre)}" placeholder="Genre filter"><input type="text" id="fa" value="${esc(S.filter.artist)}" placeholder="Artist filter"></div></div>
  <div class="card">${list.length ? list.map((s) => `<div class="song-item" data-id="${s.id}"><div class="nm2"><b>${esc(s.title)}</b><div class="small">${esc(s.artist)} · ${esc(s.genre)}</div></div>${btn('lib-play', '▶')}${btn('lib-load', 'Load')}${btn('lib-rename', 'Rename')}${btn('lib-del', 'Delete')}</div>`).join('') : `<div class="small">${S.lib.length ? 'No songs match.' : 'No saved songs yet. Save the current one with the button above.'}</div>`}</div>`;
}
function screenSettings() {
  const t = S.st.theme;
  return `<div class="card"><h3>Audio</h3><div class="sw"><span>Mute</span>${btn('mute-toggle', S.st.mute ? 'Unmute' : 'Mute', S.st.mute ? 'on' : '')}</div>
  <div class="field"><label>Volume ${S.st.volume}%</label><input type="range" id="vol" min="0" max="100" value="${S.st.volume}"></div></div>
  <div class="card"><h3>Team & sync</h3>
  <div class="sw"><span>Multi-user sync</span>${btn('sync-toggle', S.st.sync ? 'On' : 'Off', S.st.sync ? 'on' : '')}</div>
  <div class="seg">${btn('mode-group', 'Group', S.st.mode === 'group' ? 'on' : '')}${btn('mode-private', 'Private', S.st.mode === 'private' ? 'on' : '')}${btn('mode-single', 'Single-user', S.st.mode === 'single' ? 'on' : '')}</div>
  <div class="small" style="margin-top:6px">Group shares to the room. Private keeps messages on this device. Single-user turns sync off.</div></div>
  ${pairCard()}
  ${botCard()}
  <div class="card"><h3>Account</h3><div class="field"><label>Display name (no password, no email)</label><div class="row"><input type="text" id="nm" maxlength="24" value="${esc(S.st.name)}" placeholder="Your name">${btn('save-name', 'Login', 'pri')}</div></div>
  <div class="row">${btn('passphrase', 'Set team passphrase')}${btn('logout', 'Logout')}</div><div class="small">${S.pass ? 'Passphrase is set for this session.' : 'Passphrase is not set. It is asked once per session and never stored.'}</div></div>
  <div class="card"><h3>Theme</h3><div class="seg">${btn('theme-dark', 'Dark', t === 'dark' ? 'on' : '')}${btn('theme-light', 'Light', t === 'light' ? 'on' : '')}${btn('theme-hc', 'High Contrast', t === 'hc' ? 'on' : '')}${btn('theme-normal', 'Normal')}</div></div>
  <div class="card"><h3>Recording</h3><div class="sw"><span>Recording feature</span>${btn('rec-toggle', S.st.recEnabled ? 'On' : 'Off', S.st.recEnabled ? 'on' : '')}</div></div>
  <div class="card"><h3>About</h3><div class="small">CipherSync V.2 — Music-only secret messaging. Version 2.0<br>Encryption runs on this device: AES-GCM 256, key from your passphrase (PBKDF2, 250,000 rounds). The server only holds ciphertext.</div>
  <div class="row">${btn('about', 'About')}${btn('version', 'Version')}${btn('help', 'Help')}${btn('update', 'Update')}</div>
  <div class="field"><label>Bug report or feedback (saved on this device only)</label><input type="text" id="fb" maxlength="300" placeholder="Write here"></div><div class="row">${btn('bug', 'Bug Report')}${btn('feedback', 'Feedback')}</div></div>
  <div class="card"><h3>Spec preview staff (as pasted)</h3><div class="small">${C.PREVIEW_NOTES.join(' ')}<br>The spec lists 19 notes and 25 letters, so they cannot match one to one. The app plays the 19 notes exactly and spreads the 25 letters across them in order. New messages use the fixed A–Z / 0–9 table in D3–A6.</div>${btn('preview-literal', 'Play spec notes')}</div>`;
}
const SCREENS = [screenHome, screenPlay, screenShare, screenLibrary, screenSettings];
function render() {
  $('#screen').innerHTML = SCREENS[S.screen]() + (S.hangmanOpen ? '' : chipsBlock(S.screen)); renderTop(); renderTabs(); renderLog();
  if (S.screen === 1) syncPlayButtons();
  document.documentElement.dataset.theme = S.st.theme;
  document.querySelector('meta[name=theme-color]').content = { dark: '#1A1A1A', light: '#F5E9D3', hc: '#000000' }[S.st.theme];
}

// ---------- modals
function modal(html) { const m = $('#modal'); m.innerHTML = `<div class="box" role="dialog" aria-modal="true">${html}</div>`; m.hidden = false; return m; }
function closeModal() { $('#modal').hidden = true; $('#modal').innerHTML = ''; }
function ask({ title, text = '', type = 'text', ok = 'OK', placeholder = '', value = '', noInput = false }) {
  return new Promise((res) => {
    const m = modal(`<h2>${esc(title)}</h2><div class="small">${esc(text)}</div>${noInput ? '' : `<div class="field"><input id="mi" type="${type}" placeholder="${esc(placeholder)}" value="${esc(value)}" ${passFieldAttrs}></div>`}<div class="row"><button data-m="cancel">Cancel</button><button class="pri" data-m="ok">${esc(ok)}</button></div>`);
    const input = m.querySelector('#mi'); if (input) setTimeout(() => input.focus(), 30);
    const done = (v) => { closeModal(); res(v); };
    m.onclick = (e) => { const b = e.target.closest('[data-m]'); if (b) done(b.dataset.m === 'ok' ? (input ? input.value : true) : null); };
    m.onkeydown = (e) => { if (e.key === 'Enter' && input) done(input.value); if (e.key === 'Escape') done(null); };
  });
}
async function ensurePass(why) {
  if (S.pass) return S.pass; if (S.asking) return null; S.asking = true;
  const v = await ask({ title: 'Team passphrase', text: why || 'Asked once per session. Stays on this device, never sent to the server.', type: 'password', ok: 'Unlock' });
  S.asking = false; const pass = cleanPass(v); if (pass && pass.length >= 4) { S.pass = pass; processPending(); resumeInAppBots(); publishJoinKey(); return pass; }
  if (v) reply('Passphrase must be at least 4 characters.'); return null;
}

// ---------- song actions
const uid = () => Math.random().toString(36).slice(2, 10);
function setSong(song, { go: to = 1, revealAll = true } = {}) {
  stopPlay(); S.song = Object.assign({ artist: '', genre: 'Music only', id: null, preview: false }, song); S.code = ''; S.codeSig = ''; S.full = false;
  if (to != null) S.screen = to; render();
}
async function getCode() {
  if (S.code && S.codeSig === sig()) return S.code;
  if (!S.song.msg) return null; const p = await ensurePass('Needed to lock the code. Everyone on the team uses the same one.'); if (!p) return null;
  S.code = await C.encryptSong(S.song, p); S.codeSig = sig(); return S.code;
}
async function openCode(text, from) {
  if (C.isForeignCode(text) || !C.extractCode(text).startsWith(C.CODE_PREFIX)) { reply("Can't open this code. It wasn't made by CipherSync V.2."); return false; }
  const p = await ensurePass('Enter the passphrase this code was locked with.'); if (!p) { reply("Can't open this code."); return false; }
  try { const r = await C.decryptCode(text, p); setSong({ title: r.title, msg: r.msg, artist: r.artist || from || '', genre: r.genre || 'Music only', preview: r.preview }); return r; }
  catch { S.pass = ''; reply("Can't open this code."); return false; }
}
function addChar(m) { // tap/mic input while recording
  const ch = C.midiToChar(m); if (!ch || !S.recording) return;
  S.song.msg = (S.song.msg + ch).slice(0, 140); S.song.preview = false; S.code = ''; redrawStaff();
}
function addRest() { if (!S.recording || !S.song.msg || S.song.msg.endsWith(' ')) return; S.song.msg += ' '; S.code = ''; redrawStaff(); }
function redrawStaff() { const w = $('#staffwrap'); if (!w) return; w.innerHTML = staffSvg(tokens()); w.scrollLeft = w.scrollWidth; renderTop(); }

// ---------- mic (experimental)
let mic = null;
async function micStart() {
  if (mic) return; const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } });
  const ac = new (window.AudioContext || window.webkitAudioContext)(); const src = ac.createMediaStreamSource(stream); const an = ac.createAnalyser(); an.fftSize = 2048; src.connect(an);
  const buf = new Float32Array(2048); let cand = -2, cnt = 0, lastEmit = -2, silent = 0;
  const id = setInterval(() => {
    an.getFloatTimeDomainData(buf); const hz = C.detectPitch(buf, ac.sampleRate); const m = hz > 0 ? C.nearestLetterMidi(hz) : -1;
    if (m < 0) { silent++; if (silent >= 2) lastEmit = -2; if (silent === 12 && S.song.msg && !S.song.msg.endsWith(' ')) { addRest(); } cand = -2; cnt = 0; return; }
    silent = 0; if (m === cand) cnt++; else { cand = m; cnt = 1; }
    if (cnt === 4 && m !== lastEmit) { lastEmit = m; addChar(m); } else if (cnt > 20) { lastEmit = -2; }
  }, 60);
  mic = { stream, ac, id };
}
function micStop() { if (!mic) return; clearInterval(mic.id); mic.stream.getTracks().forEach((t) => t.stop()); mic.ac.close(); mic = null; S.micOn = false; }

// ---------- sync
const syncActive = () => !!(S.st.room && S.st.sync && S.st.mode === 'group' && S.loggedIn);
let pollT = null, pingT = null;
async function api(path, opt) { const r = await fetch(`/api/room/${S.st.room}/${path}`, opt); if (!r.ok) throw new Error('http ' + r.status); return r.json(); }
async function ping() {
  if (!syncActive() || document.hidden) return;
  try { const r = await api('ping', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ device: S.deviceId, name: myName() }) }); applyPresence(r); S.syncOk = true; }
  catch { S.syncOk = false; } renderTop(); if (S.screen === 0 || S.screen === 4) softRefresh();
}
async function poll() {
  if (!syncActive() || document.hidden) return;
  try {
    const r = await api(`msg?since=${S.since}&device=${S.deviceId}`); S.syncOk = true;
    const mine = (m) => !(m.d === S.deviceId) && !(m.to && m.to !== 'all' && m.to.toLowerCase() !== myName().toLowerCase());
    if (!S.since) {
      // First poll after opening or joining: show the latest team message (do not skip the room's history entirely).
      S.since = r.now || Date.now();
      const kept = (r.msgs || []).filter(mine);
      if (kept.length) { const last = kept[kept.length - 1]; S.since = Math.max(S.since, last.ts); S.pending.push(last); processPending(); }
      return;
    }
    for (const m of r.msgs) { S.since = Math.max(S.since, m.ts); if (mine(m)) S.pending.push(m); }
    if (S.pending.length) processPending();
  } catch { S.syncOk = false; renderTop(); }
}
async function processPending() {
  if (!S.pending.length) return; if (!S.pass) { reply('New team message waiting. Enter the passphrase.'); const p = await ensurePass('A team message arrived. Enter the passphrase to open it.'); if (!p) return; }
  const list = S.pending.splice(0);
  for (const m of list) {
    try {
      const r = await C.decryptCode(m.code, S.pass);
      if (r.hm && r.hm.g) { applyRemoteHangmanGuess(r.hm.g); continue; }
      S.fromBot = !!m.bot; S.fromName = m.from || (m.bot ? 'CipherBot' : 'team');
      setSong({ title: r.title, msg: r.msg, artist: S.fromName, genre: r.genre || 'Music only', preview: r.preview });
      const when = new Date(m.ts || Date.now()).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });
      S.feed.unshift({ ts: m.ts, from: S.fromName, bot: !!m.bot, title: r.title || 'New message', when });
      S.feed = S.feed.slice(0, 20);
      reply(`${m.bot ? 'BOT ' : ''}${S.fromName}: message synced. Letters under the notes.`);
      play({ revealAll: false });
    }
    catch { reply("Team message arrived but can't be opened. Check the passphrase."); }
  }
}
function restartSync() { clearInterval(pollT); clearInterval(pingT); S.since = 0; S.online = 0; S.people = 0; S.botsOnline = 0; S.names = []; S.members = []; S.syncOk = null; if (syncActive()) { ping(); poll(); pollT = setInterval(poll, 3000); pingT = setInterval(ping, 15000); if (isOwner() && S.pass) publishJoinKey(); } renderTop(); }
document.addEventListener('visibilitychange', () => { if (!document.hidden && syncActive()) { ping(); poll(); } });
function softRefresh() { /* refresh just the home/settings room text without stealing focus */ if (document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return; render(); }
async function postMsg(to = 'all') {
  if (!S.st.room) { reply('No team room. Create one in Settings.'); return false; }
  if (!syncActive()) { reply(S.st.mode === 'group' ? 'Sync is off. Enable Sync first.' : 'Not in group mode. Switch to Group Mode.'); return false; }
  const code = await getCode(); if (!code) { reply('Passphrase needed to make a code.'); return false; }
  try { await api('msg', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, from: myName(), to, ts: Date.now(), d: S.deviceId }) }); S.syncOk = true; return true; }
  catch { S.syncOk = false; reply("Couldn't reach the room. Try again."); renderTop(); return false; }
}
const rid = () => { const a = 'abcdefghijklmnopqrstuvwxyz0123456789'; const b = crypto.getRandomValues(new Uint8Array(10)); return [...b].map((x) => a[x % 36]).join(''); };
function setRoom(id) { S.st.room = id; persist(); restartSync(); render(); }

// ---------- files / clipboard
async function copyText(t) { try { await navigator.clipboard.writeText(t); return true; } catch { const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch {} ta.remove(); return ok; } }
function download(name, bytes, type) { const a = document.createElement('a'); const u = URL.createObjectURL(new Blob([bytes], { type })); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); }
function exportMidi() { if (!tokens().length) return false; const name = (S.song.title || 'song').replace(/[^\w\- ]+/g, '').trim().slice(0, 40) || 'song'; download(name + '.mid', C.tokensToMidi(tokens(), S.song.title), 'audio/midi'); return true; }
async function importMidiFile(file) {
  try {
    const r = C.midiToTokens(new Uint8Array(await file.arrayBuffer())); if (!r.tokens.length) { reply('No notes found in that MIDI file.'); return; }
    const isPrev = r.tokens.length === 19 && r.tokens.map((t) => t.midi).join() === C.previewTokens().map((t) => t.midi).join();
    const title = file.name.replace(/\.(mid|midi)$/i, '').slice(0, 40) || 'Imported';
    setSong({ title: isPrev ? C.PREVIEW_TITLE : title.toUpperCase(), msg: isPrev ? C.PREVIEW_TITLE : C.normalizeMessage(C.tokensToText(r.tokens)), preview: isPrev, artist: 'Imported' });
    reply('Imported. Playing now.'); if (r.approx) reply(`${r.approx} note(s) were outside the table and snapped to the nearest.`); play({ revealAll: false });
  } catch (e) { reply("Couldn't read that MIDI file."); }
}

// ---------- state helpers for commands
const themeNames = { dark: 'Dark mode enabled.', light: 'Light mode enabled.', hc: 'High contrast enabled.', normal: 'Normal theme restored.' };
function setTheme(k) { S.st.theme = k === 'normal' ? 'dark' : k; persist(); render(); return themeNames[k]; }
function findSong(q) { q = q.toLowerCase(); return S.lib.find((s) => s.title.toLowerCase() === q) || S.lib.find((s) => s.title.toLowerCase().includes(q)); }
function saveCurrent(title) {
  if (title) S.song.title = title.toUpperCase().slice(0, 60);
  if (!S.song.msg) return false;
  if (S.song.title === 'UNTITLED' || !S.song.title) S.song.title = 'UNTITLED ' + (S.lib.length + 1);
  const rec = { id: S.song.id || uid(), title: S.song.title, artist: S.song.artist || myName(), genre: S.song.genre || 'Music only', msg: S.song.msg, preview: !!S.song.preview, ts: Date.now() };
  const i = S.lib.findIndex((s) => s.id === rec.id); if (i >= 0) S.lib[i] = rec; else S.lib.unshift(rec); S.song.id = rec.id; persist(); render(); return true;
}
function startRecording() {
  if (!S.st.recEnabled) return 'Recording is disabled.';
  stopPlay(); S.recording = true; S.song = { title: 'UNTITLED', artist: myName(), genre: 'Music only', msg: '', preview: false, id: null }; S.code = ''; S.screen = 1; S.full = false; render();
  return 'Recording started. Play the track, tap Stop when done. Letters will appear automatically.';
}
async function stopRecording() {
  micStop(); const was = S.recording; S.recording = false; render();
  if (!S.song.msg) return was ? 'Recording stopped. Nothing was recorded.' : 'Not recording. Tap Record first.';
  const c = await getCode(); return c ? 'Recording stopped. Encrypted code generated. Tap Share to send.' : 'Recording stopped. Passphrase needed to make the code.';
}
let pendingSendTo = false;
const clip = (s, n = 79) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function runHangmanCmd(cmd, arg, { share = false } = {}) {
  const r = HM.handleHangmanCommand(cmd, arg, S.hangmanBag);
  S.hangman = r.game || S.hangman;
  const opens = cmd === 'hangman' || cmd === 'hangman-new' || cmd === 'hangman-guess' || cmd === 'hangman-giveup' || cmd === 'hangman-current';
  if (opens || S.hangmanOpen) { S.hangmanOpen = true; if (S.screen !== 1) S.screen = 1; }
  render();
  if (share && r.kind && r.kind !== 'repeat' && r.kind !== 'need-letter' && arg) postHangmanGuess(arg);
  return r.reply;
}
function openHangmanDefault() { return runHangmanCmd('hangman'); }
function openHangmanFromSong() {
  const preview = !!(S.song && S.song.preview);
  const msg = preview ? C.PREVIEW_TITLE : (S.song && S.song.msg);
  if (!msg) return openHangmanDefault();
  const r = HM.startWithMessage(msg, { preview });
  S.hangmanBag.game = r.game; S.hangman = r.game; S.hangmanOpen = true; go(1); return r.reply;
}
function applyRemoteHangmanGuess(letter) {
  if (!S.hangmanBag) S.hangmanBag = { game: null };
  if (!S.hangmanBag.game) S.hangmanBag.game = HM.createGame(C.PREVIEW_TITLE, { preview: true });
  const r = HM.guessLetter(S.hangmanBag.game, letter);
  S.hangmanBag.game = r.game; S.hangman = r.game; S.hangmanOpen = true;
  if (S.screen === 1) render();
  reply('Play together: ' + r.reply);
}
async function postHangmanGuess(letter) {
  if (!S.hangmanTogether || !syncActive() || !S.pass) return;
  const L = String(letter || '').toUpperCase().slice(0, 1);
  if (!/^[A-Z0-9]$/.test(L)) return;
  try {
    const code = await C.encryptBox({ t: 'Hangman', m: 'HANGMAN', g: 'Hangman', hm: { g: L } }, S.pass);
    await api('msg', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, from: myName(), to: 'all', ts: Date.now(), d: S.deviceId }) });
  } catch { /* keep the local game even if the room write fails */ }
}

// ---------- the command runner (spec 3.5)
async function run(raw) {
  const text = raw.trim(); if (!text) return;
  if (pendingSendTo) { pendingSendTo = false; const to = text.toLowerCase() === 'all' ? 'all' : text.slice(0, 30); reply(null, text); return reply(await sendTo(to)); }
  reply(null, clip(text, 60));
  if (C.isForeignCode(text) || /^GTv2\./.test(C.extractCode(text))) { const r = await openCode(text); if (r) { reply(r.msg || r.title); play({ revealAll: false }); } return; }
  const c = C.parseCommand(text); let r;
  switch (c.cmd) {
    case 'preview-title': setSong({ title: C.PREVIEW_TITLE, msg: C.PREVIEW_TITLE, preview: true, artist: 'CipherSync' }, { go: 0 }); r = C.PREVIEW_TITLE; break;
    case 'ready': r = S.st.recEnabled && syncActive() ? 'CipherSync V.2 ready. Recording + multi-user sync enabled.' : `CipherSync V.2 ready. Recording ${S.st.recEnabled ? 'on' : 'off'}, sync ${syncActive() ? 'on' : 'off'}.`; break;
    case 'record': r = startRecording(); break;
    case 'stop': r = await stopRecording(); break;
    case 'share': r = await doShare(); break;
    case 'play': r = play({ revealAll: false }) ? 'Playing full MIDI…' : 'Paste code or tap Record?'; break;
    case 'listen': S.full = false; r = play({ revealAll: true }) ? 'Full track playing. Letters visible instantly.' : 'Paste code or tap Record?'; break;
    case 'copy': { const code = await getCode(); r = !code ? 'Nothing to copy yet. Tap Record or paste code.' : (await copyText(code)) ? 'Code copied to clipboard. Paste to team.' : "Couldn't copy. Long-press the code on Share."; if (code) go(2); break; }
    case 'new': stopPlay(); micStop(); S.recording = false; setSong({ title: 'UNTITLED', msg: '', preview: false, artist: myName() }, { go: 1 }); r = 'Ready for new track. Tap Record or paste code.'; break;
    case 'help': { const [n, d] = C.STATES[S.screen]; r = `STATE ${S.screen + 1}: ${n} — ${d}`; helpModal(); break; }
    case 'library': go(3); r = clip('Saved songs: ' + (S.lib.length ? S.lib.map((s) => s.title).join(', ') : 'none yet')); break;
    case 'settings': go(4); r = `${S.st.mute ? 'Muted' : 'Unmuted'}. Volume ${S.st.volume}%. Multi-user sync ${syncOnOff()}.`; break;
    case 'mute': S.st.mute = true; applyVol(); persist(); r = 'Audio muted.'; render(); break;
    case 'unmute': S.st.mute = false; applyVol(); persist(); r = 'Audio unmuted.'; render(); break;
    case 'volume': S.st.volume = c.arg; applyVol(); persist(); r = `Volume set to ${c.arg}%.`; if (S.screen === 4) render(); break;
    case 'full': S.full = true; if (S.screen !== 1) S.screen = 1; render(); r = S.song.msg ? (S.song.preview ? C.PREVIEW_TITLE : S.song.msg) : 'Nothing to show. Tap Record or paste code.'; break;
    case 'preview': r = play({ maxMs: 10000, revealAll: false }) ? 'Preview: ' + clip(C.tokensToText(tokens().slice(0, 25)).trim(), 70) : 'Paste code or tap Record?'; break;
    case 'export': r = exportMidi() ? 'MIDI file ready. Send to anyone.' : 'Nothing to export. Tap Record or paste code.'; break;
    case 'import': $('#midifile').click(); r = 'Choose a .mid file.'; break;
    case 'syncstatus': if (!S.st.room) r = 'No team room yet. Create one in Settings.'; else if (!syncActive()) r = 'Sync is off. 0 team members online.'; else { await ping(); r = `${onlineLabel()}.${S.syncOk ? ' Message synced.' : ' Room unreachable.'}`; } break;
    case 'single': S.st.mode = 'single'; S.st.sync = false; persist(); restartSync(); render(); r = 'Single-user mode. No sync.'; break;
    case 'clear': stopPlay(); S.log = []; S.song = { title: 'UNTITLED', msg: '', preview: false, artist: myName(), genre: 'Music only', id: null }; S.code = ''; render(); r = 'App screen cleared.'; break;
    case 'reload': stopPlay(); micStop(); S.recording = false; S.full = false; setSong({ title: C.PREVIEW_TITLE, msg: C.PREVIEW_TITLE, preview: true, artist: 'CipherSync' }, { go: 0 }); r = 'App reloaded. Mapping restored.'; break;
    case 'about': r = 'CipherSync V.2 — Music-only secret messaging. Version 2.0'; break;
    case 'version': r = '2.0'; break;
    case 'update': r = await doUpdate(); break;
    case 'bug': S.st.bugs.push({ t: Date.now(), text: c.arg || '', screen: S.screen }); persist(); r = 'Bug logged. Thank you.'; break;
    case 'feedback': S.st.feedback.push({ t: Date.now(), text: c.arg || '' }); persist(); r = 'Feedback received.'; break;
    case 'sendall': r = await sendTo('all'); break;
    case 'sendto': if (c.arg) r = await sendTo(c.arg.toLowerCase() === 'all' ? 'all' : c.arg); else { pendingSendTo = true; r = 'Username or "all"?'; } break;
    case 'group': S.st.mode = 'group'; persist(); restartSync(); render(); r = 'Group mode activated. Everyone sees same thing.'; break;
    case 'private': S.st.mode = 'private'; persist(); restartSync(); render(); r = 'Private mode. Only you see message.'; break;
    case 'dark': case 'light': case 'hc': case 'normal': r = setTheme(c.cmd); break;
    case 'rec-on': S.st.recEnabled = true; persist(); render(); r = 'Recording feature unlocked.'; break;
    case 'rec-off': S.st.recEnabled = false; if (S.recording) { S.recording = false; micStop(); } persist(); render(); r = 'Recording disabled.'; break;
    case 'sync-on': S.st.sync = true; if (S.st.mode === 'single') S.st.mode = 'group'; persist(); restartSync(); render(); r = 'Multi-user sync enabled.'; break;
    case 'sync-off': S.st.sync = false; persist(); restartSync(); render(); r = 'Sync disabled.'; break;
    case 'save': r = saveCurrent(c.arg) ? 'Song saved to library.' : 'Nothing to save. Tap Record or paste code.'; break;
    case 'load': { const s = c.arg && findSong(c.arg); if (!c.arg) { go(3); r = 'Which song? Name it or tap Load.'; } else if (!s) r = 'No song with that name.'; else { loadLib(s); r = 'Song loaded.'; } break; }
    case 'delete': { const s = c.arg ? findSong(c.arg) : S.lib.find((x) => x.id === S.song.id); if (!s) r = 'No song to delete.'; else { S.lib = S.lib.filter((x) => x.id !== s.id); persist(); render(); r = 'Song deleted.'; } break; }
    case 'rename': { if (!c.arg) { r = 'Rename Song <new name>'; break; } S.song.title = c.arg.toUpperCase().slice(0, 60); const s = S.lib.find((x) => x.id === S.song.id); if (s) { s.title = S.song.title; persist(); } render(); r = 'Song renamed.'; break; }
    case 'search': { S.filter.q = c.arg || ''; go(3); const n = filteredLib(); r = n.length ? clip(`${n.length} found: ${n.map((s) => s.title).join(', ')}`) : 'No songs match.'; break; }
    case 'genre': S.filter.genre = c.arg || ''; go(3); r = c.arg ? 'Filter applied.' : 'Filter cleared.'; break;
    case 'artist': S.filter.artist = c.arg || ''; go(3); r = c.arg ? 'Filter applied.' : 'Filter cleared.'; break;
    case 'logout': stopPlay(); micStop(); S.recording = false; S.pass = ''; S.code = ''; S.codeSig = ''; S.loggedIn = false; restartSync(); render(); r = 'Logged out. App ready for new session.'; break;
    case 'login': if (c.arg) { S.st.name = c.arg.slice(0, 24); persist(); } S.loggedIn = true; restartSync(); render(); r = `Logged in as ${myName()}. Ready.`; break;
    case 'hangman': r = runHangmanCmd('hangman'); break;
    case 'hangman-new': r = runHangmanCmd('hangman-new'); break;
    case 'hangman-guess': r = runHangmanCmd('hangman-guess', c.arg, { share: true }); break;
    case 'hangman-giveup': r = runHangmanCmd('hangman-giveup'); break;
    case 'hangman-status': r = runHangmanCmd('hangman-status'); break;
    case 'hangman-lives': r = runHangmanCmd('hangman-lives'); break;
    case 'hangman-win': r = runHangmanCmd('hangman-win'); break;
    case 'hangman-lose': r = runHangmanCmd('hangman-lose'); break;
    default: r = 'Paste code or tap Record?';
  }
  if (r != null) reply(r);
}
async function sendTo(to) {
  const ok = await postMsg(to); return ok ? (to === 'all' ? 'Message sent to entire team.' : `Message sent to ${to}.`) : null;
}
async function doShare() {
  const code = await getCode(); if (!code) return 'Nothing to share. Tap Record or paste code.';
  const link = location.origin + '/#c=' + code; let sent = false;
  if (S.screen !== 2) go(2);
  if (navigator.share) { try { await navigator.share({ title: 'CipherSync V.2', text: 'Encrypted CipherSync message', url: link }); sent = true; } catch (e) { if (e && e.name === 'AbortError') return 'Share cancelled.'; } }
  if (!sent) sent = await copyText(link);
  const posted = syncActive() ? await postMsg('all') : false;
  if (posted) return 'Link sent. All team members see the same letters appear at the same time.';
  return sent ? 'Link sent. Team opens it with the passphrase.' : "Couldn't share. Copy the code on this screen.";
}
async function doUpdate() {
  try { if ('serviceWorker' in navigator) { const reg = await navigator.serviceWorker.getRegistration(); if (reg) await reg.update(); } const ks = await caches.keys(); } catch {}
  return 'Updating… Mapping updated.';
}
function loadLib(s) { setSong({ title: s.title, msg: s.msg, artist: s.artist, genre: s.genre, preview: s.preview, id: s.id }, { go: 1 }); }
function helpModal() {
  modal(`<h2>5 states</h2>${C.STATES.map(([n, d], i) => `<div class="st ${i === S.screen ? 'cur' : ''}"><b>STATE ${i + 1}</b><span>${n} — ${d}</span></div>`).join('')}<div class="small" style="margin:8px 0">Type commands like Record, Stop, Share, Hangman Cipher, Guess A, Mute, Volume 50, Dark Mode, Sync Status. Paste a code to open it.</div><div class="row"><button class="pri" data-m="ok">Close</button></div>`).onclick = (e) => { if (e.target.closest('[data-m]') || e.target.id === 'modal') closeModal(); };
}



async function publishJoinKey() {
  if (!isOwner() || !S.pass || !S.st.room) return;
  if (S.joinPublished) return;
  try {
    const chk = await fetch('/api/room/' + S.st.room + '/join-key');
    if (chk.ok) {
      const j = await chk.json();
      if (j && j.enabled) { S.joinPublished = true; return; }
    }
    const mat = await C.makeJoinMaterial(S.pass);
    const r = await fetch('/api/room/' + S.st.room + '/join-key', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + S.st.ownerKey, 'content-type': 'application/json' },
      body: JSON.stringify({ alg: mat.alg, publicJwk: mat.publicJwk, wrapped: mat.wrapped }),
    });
    if (r.ok) S.joinPublished = true;
  } catch { /* ignore; relay join can wait until the next open */ }
}

// ---------- rooms, pairing, in-app CipherBot, setup wizard
async function claimRoom(id, ownerKey) {
  const r = await fetch(`/api/room/${id}/claim`, { method: 'POST', headers: { authorization: 'Bearer ' + ownerKey, 'content-type': 'application/json' }, body: '{}' });
  return r.ok;
}
async function createTeam() {
  if (!S.pass) { const p = await ensurePass('Choose the team passphrase. Share it in person — it is never stored or sent, and it is not in the invite link.'); if (!p) return; }
  const id = rid(); const owner = newToken('cso2.');
  if (!(await claimRoom(id, owner))) { reply("Couldn't create the team room. Try again."); return; }
  S.st.ownerKey = owner; S.st.ownerRoom = id; S.st.room = id; S.st.sync = true; S.st.setupDone = true;
  if (S.st.mode === 'single') S.st.mode = 'group';
  if (!S.st.name) S.st.name = 'Me';
  S.loggedIn = true; persist(); S.joinPublished = false; restartSync(); render();
  publishJoinKey();
  reply('Team created. Use Pair account to invite the other person. Share the passphrase separately.');
}
async function joinTeam(id) {
  if (S.st.ownerRoom !== id) { /* joining another room: keep own owner token in case we return, but do not claim */ }
  S.st.room = id; S.st.sync = true; S.st.setupDone = true; S.st.pendingJoin = '';
  if (S.st.mode === 'single') S.st.mode = 'group';
  if (!S.st.name) S.st.name = 'Me';
  S.loggedIn = true; persist(); restartSync(); render();
  if (isOwner()) loadBots();
  reply(S.pass ? 'Paired with the room. Messages open with your passphrase.' : 'Paired with the room. Enter the passphrase if you have not already.');
}
function leaveTeam() {
  stopInAppBots();
  S.st.room = ''; persist(); restartSync(); render();
  reply('Left the team room.');
}
async function loadBots() {
  if (!isOwner()) { S.bots = []; return; }
  try {
    const r = await fetch(`/api/room/${S.st.room}/bots`, { headers: { authorization: 'Bearer ' + S.st.ownerKey } });
    if (r.ok) S.bots = (await r.json()).bots || [];
  } catch { /* ignore */ }
}
async function revokeBot(id) {
  if (!id || !isOwner()) return;
  const r = await fetch(`/api/room/${S.st.room}/bots/revoke`, { method: 'POST', headers: { authorization: 'Bearer ' + S.st.ownerKey, 'content-type': 'application/json' }, body: JSON.stringify({ id }) });
  if (!r.ok) return reply("Couldn't revoke that bot.");
  const live = S.inBots.find((b) => b.id === id);
  if (live) { live.bot.stop(); S.inBots = S.inBots.filter((b) => b.id !== id); saveInBots(); }
  await loadBots(); render();
  reply('Bot revoked. Its key will no longer work.');
}
function saveInBots() {
  const rows = S.inBots.map((b) => ({ id: b.id, name: b.name, key: b.key }));
  try { sessionStorage.setItem('cipherbots.v1.inbots', JSON.stringify(rows)); } catch {}
}
function loadInBotKeys() {
  try { return JSON.parse(sessionStorage.getItem('cipherbots.v1.inbots') || '[]'); } catch { return []; }
}
async function startInAppBot(rec) {
  if (!S.pass || !S.st.room) return null;
  const bot = createCipherBot({
    baseUrl: location.origin, room: S.st.room, botKey: rec.key, passphrase: S.pass, name: rec.name, pollMs: 3000,
    onEvent: (e) => { if (e.type === 'revoked') { S.inBots = S.inBots.filter((b) => b.id !== rec.id); saveInBots(); render(); } },
  });
  await bot.start();
  S.inBots = S.inBots.filter((b) => b.id !== rec.id);
  S.inBots.push({ id: rec.id, name: rec.name, key: rec.key, bot });
  saveInBots();
  return bot;
}
function stopInAppBots() {
  for (const b of S.inBots) try { b.bot.stop(); } catch {}
  S.inBots = [];
  try { sessionStorage.removeItem('cipherbots.v1.inbots'); } catch {}
}
async function resumeInAppBots() {
  if (!S.pass || !S.st.room) return;
  for (const rec of loadInBotKeys()) {
    if (S.inBots.some((b) => b.id === rec.id)) continue;
    try { await startInAppBot(rec); } catch { /* key may have been revoked */ }
  }
  if (isOwner()) await loadBots();
  if (S.inBots.length && (S.screen === 0 || S.screen === 4)) render();
}
async function addCipherBot() {
  if (S.addingBot) return;
  if (!S.st.room) { reply('Create or join a team first.'); return; }
  if (!isOwner()) { reply('Only the person who created this room can add a bot.'); return; }
  if (!S.pass) { const p = await ensurePass('The CipherBot needs the team passphrase to open and send codes. It stays on this phone.'); if (!p) return; }
  S.addingBot = true; render();
  try {
    const n = S.inBots.length === 0 ? 'CipherBot' : 'CipherBot ' + (S.inBots.length + 1);
    const r = await fetch(`/api/room/${S.st.room}/bots`, { method: 'POST', headers: { authorization: 'Bearer ' + S.st.ownerKey, 'content-type': 'application/json' }, body: JSON.stringify({ name: n }) });
    if (!r.ok) { reply(r.status === 400 ? 'Bot limit reached.' : "Couldn't create a bot."); return; }
    const rec = await r.json(); // rec.key shown only in memory for the in-app bot
    await startInAppBot({ id: rec.id, name: rec.name, key: rec.key });
    await loadBots();
    try { await S.inBots[S.inBots.length - 1].bot.send('CipherSync V.2 ready. Recording + multi-user sync enabled.', { title: rec.name }); } catch {}
    render();
    reply(`${rec.name} is on in this room. It will answer commands from people and can talk to other bots.`);
  } catch { reply("Couldn't start CipherBot."); }
  finally { S.addingBot = false; render(); }
}


const passFieldAttrs = 'autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" inputmode="text"';
function cleanPass(s) { return String(s || '').replace(/\u00a0/g, ' ').trim(); }

async function verifyRoomPass(room, pass) {
  const p = cleanPass(pass);
  if (!p || p.length < 4) return { ok: false, error: 'short' };
  try {
    const r = await fetch('/api/room/' + room + '/msg?since=0');
    if (!r.ok) return { ok: false, error: r.status >= 500 ? 'network' : 'room' };
    const data = await r.json().catch(() => ({}));
    const msgs = data.msgs || [];
    if (msgs.length) {
      try { await C.decryptCode(msgs[msgs.length - 1].code, p); return { ok: true }; }
      catch { return { ok: false, error: 'passphrase' }; }
    }
    const ch = await fetch('/api/room/' + room + '/self-join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ step: 'challenge' }) });
    if (ch.status === 404) return { ok: false, error: 'room' };
    if (ch.status === 409) return { ok: true }; // room exists but has no check material yet
    if (!ch.ok) return { ok: false, error: 'network' };
    const j = await ch.json().catch(() => ({}));
    if (j.wrapped) {
      try { await C.decryptBytes(j.wrapped, p); return { ok: true }; }
      catch { return { ok: false, error: 'passphrase' }; }
    }
    return { ok: true };
  } catch { return { ok: false, error: 'network' }; }
}
function passError(kind) {
  return ({
    passphrase: 'Wrong passphrase. Check it and try again. It is not in the invite link.',
    room: 'That room was not found. Check the invite link.',
    network: "Couldn't reach the room. Check your connection and try again.",
    short: 'Passphrase must be at least 4 characters.',
  })[kind] || "Couldn't join the room. Try again.";
}
function readPairId() {
  const h = String(location.hash || '');
  const m = /^#(?:pair|room)=([a-z0-9]{10})/i.exec(h);
  return m ? m[1].toLowerCase() : '';
}
function setSetupBusy(on, label) {
  const btn = $('#setup [data-wiz="start"], #setup [data-wiz="pairgo"]');
  const prog = $('#setup-progress');
  const err = $('#setup-err');
  if (err) err.hidden = true;
  if (btn) btn.disabled = !!on;
  if (prog) { prog.hidden = !on; const lab = prog.querySelector('.setup-progress-label'); if (lab && label) lab.textContent = label; }
}
function showSetupErr(msg) {
  const err = $('#setup-err');
  if (err) { err.hidden = !msg; err.textContent = msg || ''; }
  else if (msg) reply(msg);
}

async function completePair(room, pass, name) {
  const n = String(name || '').trim().slice(0, 24);
  if (n) S.st.name = n;
  if (!S.st.name) S.st.name = 'Me';
  setSetupBusy(true, 'Checking the passphrase…');
  const v = await verifyRoomPass(room, pass);
  if (!v.ok) { setSetupBusy(false); showSetupErr(passError(v.error)); return false; }
  S.pass = cleanPass(pass);
  setSetupBusy(true, 'Joining the team…');
  try { await joinTeam(room); closeSetup(); render(); return true; }
  catch { setSetupBusy(false); showSetupErr(passError('network')); return false; }
}

function needsSetup() { if (new URLSearchParams(location.search).get('ready') === '1') return false; return !S.st.setupDone && !S.st.room; }
let wizPass = '';
function openSetup(step, joinId) {
  S.wiz = step || 1;
  if (joinId) { S.wizJoin = true; S.st.pendingJoin = joinId; }
  if (joinId && (step === 2 || step === 3 || step === 'pair')) { renderPairSetup(joinId); return; }
  renderSetup();
}
function openPairSetup(roomId) { renderPairSetup(roomId); }
function renderPairSetup(roomId) {
  const el = $('#setup'); if (!el) return;
  const id = String(roomId || S.st.pendingJoin || '').toLowerCase();
  S.wizJoin = true; S.st.pendingJoin = id; S.wiz = 3;
  $('#app').classList.add('setup-on');
  el.hidden = false;
  const name = S.st.name || '';
  el.innerHTML = `<img class="wiz-art" src="/icon.svg" alt="" width="100" height="100"><div class="hero"><div class="sub">Cipher Bots</div></div>
    <div class="stepn">JOIN A TEAM</div><div class="big">You have an invite link</div>
    <div class="small">This link is for room <span class="roomid">${esc(id)}</span>. Enter the name the team should call you, then the passphrase you were told — it is not in the link.</div>
    <div class="field"><label>Display name</label><input type="text" id="wiz-name" maxlength="24" value="${esc(name)}" placeholder="Your name" autocapitalize="words" autocomplete="off"></div>
    <div class="field"><label>Passphrase</label><input type="password" id="wiz-pass" value="" ${passFieldAttrs} placeholder="The passphrase you were told"></div>
    <p class="err" id="setup-err" hidden></p>
    <div class="progress" id="setup-progress" hidden><span class="spin" aria-hidden="true"></span><span class="setup-progress-label">Checking the passphrase…</span></div>
    <div class="row"><button class="pri" data-wiz="pairgo">Join this team</button></div>`;
  setTimeout(() => $('#wiz-pass')?.focus(), 50);
}
function closeSetup() { const el = $('#setup'); if (el) { el.hidden = true; el.innerHTML = ''; } $('#app').classList.remove('setup-on'); }
function renderSetup() {
  const el = $('#setup'); if (!el) return;
  if (!needsSetup() && !(el.hidden === false && !S.st.setupDone)) {
    // still show while mid-wizard before setupDone
  }
  if (S.st.setupDone && S.st.room) { closeSetup(); return; }
  $('#app').classList.add('setup-on');
  el.hidden = false;
  const name = S.st.name || 'Me';
  const joinId = S.st.pendingJoin || '';
  const step1 = `<div class="stepn">STEP 1 OF 3</div><div class="big">What should the team call you?</div>
    <div class="field"><label>Display name</label><input type="text" id="wiz-name" maxlength="24" value="${esc(name)}" placeholder="Me"></div>
    <div class="row"><button class="pri" data-wiz="to2">Next</button></div>`;
  const step2 = `<div class="stepn">STEP 2 OF 3</div><div class="big">Create a team or pair with one</div>
    <div class="small">A team room is how two accounts, and any bots, see the same letters at the same time.</div>
    <div class="row" style="margin-top:14px"><button class="pri" data-wiz="create">Create a team</button></div>
    <div class="field"><label>Or pair with an existing room</label><div class="row"><input type="text" id="wiz-join" maxlength="10" autocapitalize="off" value="${esc(joinId)}" placeholder="10-character room id"><button data-wiz="join">Pair</button></div></div>
    <div class="row"><button data-wiz="back1">Back</button></div>`;
  const step3 = `<div class="stepn">STEP 3 OF 3</div><div class="big">Set the team passphrase</div>
    <div class="small">${S.wizJoin ? 'Type the passphrase your teammate told you. It is not in the invite link. It stays on this phone and is never sent to the server (at least 4 characters).' : 'Choose a new passphrase for this team. Do not use one from a guide or a demo. Share it only with your team, never in the invite link. It stays on this phone and is never sent to the server (at least 4 characters).'}</div>
    <div class="field"><label>Passphrase</label><input type="password" id="wiz-pass" value="" ${passFieldAttrs} placeholder="${S.wizJoin ? 'The passphrase you were told' : 'Type a new passphrase'}"></div>
    ${S.wizJoin ? '' : '<div class="row"><button type="button" data-wiz="genpass">Make one for me</button></div>'}
    <p class="err" id="setup-err" hidden></p>
    <div class="progress" id="setup-progress" hidden><span class="spin" aria-hidden="true"></span><span class="setup-progress-label">Checking the passphrase…</span></div>
    <div class="row"><button class="pri" data-wiz="start">Start</button></div>
    <div class="row"><button data-wiz="back2">Back</button></div>`;
  el.innerHTML = `<img class="wiz-art" src="/icon.svg" alt="" width="100" height="100"><div class="hero"><div class="sub">CipherSync V.2</div></div>${S.wiz === 1 ? step1 : S.wiz === 2 ? step2 : step3}`;
}
document.addEventListener('click', async (e) => {
  const w = e.target.closest('[data-wiz]'); if (!w) return;
  const a = w.dataset.wiz;
  if (a === 'to2') { const v = ($('#wiz-name')?.value || '').trim() || 'Me'; S.st.name = v.slice(0, 24); S.loggedIn = true; persist(); S.wiz = 2; renderSetup(); return; }
  if (a === 'back1') { S.wiz = 1; renderSetup(); return; }
  if (a === 'back2') { S.wiz = 2; wizPass = ''; renderSetup(); return; }
  if (a === 'genpass') { const el = $('#wiz-pass'); if (el) { el.type = 'text'; el.value = suggestPass(); el.focus(); el.select(); } return; }
  if (a === 'create') { S.wizJoin = false; S.st.pendingJoin = ''; wizPass = ''; S.wiz = 3; renderSetup(); return; }
  if (a === 'join') { const v = ($('#wiz-join')?.value || '').trim().toLowerCase(); if (!/^[a-z0-9]{10}$/.test(v)) { const box = $('#wiz-join'); if (box) box.setAttribute('placeholder', 'Need a 10-character room id'); return; } S.wizJoin = true; S.st.pendingJoin = v; S.wiz = 3; renderSetup(); return; }
  if (a === 'pairgo') {
    const name = ($('#wiz-name')?.value || '').trim();
    const pass = cleanPass($('#wiz-pass')?.value);
    if (pass.length < 4) { showSetupErr(passError('short')); return; }
    const room = S.st.pendingJoin || '';
    if (!/^[a-z0-9]{10}$/.test(room)) { showSetupErr(passError('room')); return; }
    await completePair(room, pass, name);
    return;
  }
  if (a === 'start') {
    const pass = cleanPass($('#wiz-pass')?.value);
    if (pass.length < 4) { showSetupErr(passError('short')); return; }
    if (S.wizJoin && S.st.pendingJoin) { await completePair(S.st.pendingJoin, pass, S.st.name); return; }
    S.pass = pass; wizPass = pass;
    setSetupBusy(true, 'Creating your team…');
    try { await createTeam(); closeSetup(); render(); }
    catch { setSetupBusy(false); showSetupErr(passError('network')); }
  }
});

// ---------- events
document.addEventListener('click', async (e) => {
  const tab = e.target.closest('[data-go]'); if (tab) { go(Number(tab.dataset.go)); return; }
  const key = e.target.closest('[data-key]'); if (key) { const m = Number(key.dataset.key); tone(m); addChar(m); return; }
  const hm = e.target.closest('[data-hm]'); if (hm) { return reply(runHangmanCmd('hangman-guess', hm.dataset.hm, { share: true })); }
  const chip = e.target.closest('[data-runcmd]'); if (chip && !e.target.closest('#modal')) { run(chip.dataset.runcmd); return; }
  const b = e.target.closest('[data-act]'); if (!b) return; const a = b.dataset.act; const id = b.closest('[data-id]')?.dataset.id;
  const cmd = { record: 'record', stop: 'stop', play: 'play', share: 'share', copy: 'copy code', export: 'export midi', import: 'import midi', sendall: 'send to all', sendto: 'send to specific user', preview: 'preview only', help: 'help', save: 'save song', new: 'new song', about: 'about', version: 'version', update: 'update', logout: 'logout' }[a];
  if (cmd) return run(cmd);
  switch (a) {
    case 'go-3': return go(3); case 'go-4': return go(4);
    case 'stopplay': return stopPlay();
    case 'full': S.full = !S.full; return render();
    case 'mic': if (S.micOn) { micStop(); } else { try { await micStart(); S.micOn = true; } catch { reply('Microphone not allowed. Use the tap keyboard.'); } } return render();
    case 'compose': { const v = C.normalizeMessage($('#compose').value); if (!v) return reply('Type letters or digits first.'); stopPlay(); S.song = { title: 'UNTITLED', artist: myName(), genre: 'Music only', msg: v, preview: false, id: null }; S.code = ''; S.screen = 1; render(); return reply('Notes ready. Tap Play or Stop to make the code.'); }
    case 'rest': if (S.recording) addRest(); return; case 'back': if (S.recording) { S.song.msg = S.song.msg.slice(0, -1); S.code = ''; redrawStaff(); } return;
    case 'mkcode': { const c = await getCode(); render(); return reply(c ? 'Code ready. Tap Copy Code or Share.' : 'Passphrase needed to make the code.'); }
    case 'open': { const t = $('#pastebox').value; if (!t.trim()) return; return run(t); }
    case 'lib-play': { const s = S.lib.find((x) => x.id === id); if (s) { loadLib(s); play({ revealAll: false }); } return; }
    case 'lib-load': { const s = S.lib.find((x) => x.id === id); if (s) { loadLib(s); reply('Song loaded.'); } return; }
    case 'lib-rename': { const s = S.lib.find((x) => x.id === id); if (!s) return; const v = await ask({ title: 'Rename song', value: s.title, ok: 'Rename' }); if (v && v.trim()) { s.title = v.trim().toUpperCase().slice(0, 60); if (S.song.id === s.id) S.song.title = s.title; persist(); render(); reply('Song renamed.'); } return; }
    case 'lib-del': { S.lib = S.lib.filter((x) => x.id !== id); persist(); render(); return reply('Song deleted.'); }
    case 'mute-toggle': return run(S.st.mute ? 'unmute' : 'mute');
    case 'sync-toggle': return run(S.st.sync ? 'disable sync' : 'enable sync');
    case 'mode-group': return run('group mode'); case 'mode-private': return run('private mode'); case 'mode-single': return run('one user only');
    case 'theme-dark': return run('dark mode'); case 'theme-light': return run('light mode'); case 'theme-hc': return run('high contrast'); case 'theme-normal': return run('normal theme');
    case 'rec-toggle': return run(S.st.recEnabled ? 'disable recording' : 'enable recording');
    case 'create-team': return createTeam();
    case 'join-team': {
      const v = ($('#joinid').value || '').trim().toLowerCase();
      if (!/^[a-z0-9]{10}$/.test(v)) return reply('Room id is 10 letters and digits.');
      const p = S.pass || await ensurePass('Enter the team passphrase to pair. It is not in the invite link.');
      if (!p) return;
      const chk = await verifyRoomPass(v, p);
      if (!chk.ok) return reply(passError(chk.error));
      return joinTeam(v);
    }
    case 'leave': return leaveTeam();
    case 'copy-invite': return reply((await copyText(inviteUrl())) ? 'Invite link copied. No passphrase inside.' : "Couldn't copy the link.");
    case 'add-bot': return addCipherBot();
    case 'stop-bots': stopInAppBots(); render(); return reply('Stopped CipherBots on this phone.');
    case 'revoke-bot': return revokeBot(id);
    case 'all-cmds': return allCmdsModal();
    case 'save-name': { const v = ($('#nm').value || '').trim(); if (!v) return reply('Type a display name first.'); return run('login ' + v); }
    case 'passphrase': { S.pass = ''; const p = await ensurePass('Set the passphrase for this session.'); render(); return reply(p ? 'Passphrase set for this session.' : null); }
    case 'bug': case 'feedback': return;
    case 'preview-literal': { go(1); S.song = { title: C.PREVIEW_TITLE, msg: C.PREVIEW_TITLE, preview: true, artist: 'CipherSync', genre: 'Music only', id: null }; render(); return play({ revealAll: false }); }
    case 'hangman': return reply(openHangmanDefault());
    case 'hangman-current': return reply(openHangmanFromSong());
    case 'hangman-new': return run('New Hangman Game');
    case 'hangman-giveup': return run('Give Up');
    case 'hangman-play': return reply(play({ revealAll: true }) ? 'Playing the revealed notes…' : 'No notes to play yet.');
    case 'hangman-close': S.hangmanOpen = false; render(); return reply('Hangman closed.');
    case 'hangman-together': S.hangmanTogether = !S.hangmanTogether; render(); return reply(S.hangmanTogether ? 'Play together is on. Guesses go to the room encrypted.' : 'Play together is off.');
  }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'vol') { S.st.volume = Number(e.target.value); applyVol(); persist(); e.target.previousElementSibling.textContent = `Volume ${S.st.volume}%`; }
  if (e.target.id === 'fq') S.filter.q = e.target.value; if (e.target.id === 'fg') S.filter.genre = e.target.value; if (e.target.id === 'fa') S.filter.artist = e.target.value;
});
document.addEventListener('change', (e) => { if (['fq', 'fg', 'fa'].includes(e.target.id)) render(); });
$('#cmdform').addEventListener('submit', (e) => { e.preventDefault(); const v = $('#cmd').value; $('#cmd').value = ''; run(v); });
$('#midifile').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importMidiFile(f); });
const KEYROWS = 'zxcvbnmasdfghjklqwertyuiop'; const DKEYS = '1234567890';
document.addEventListener('keydown', (e) => {
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || e.ctrlKey || e.metaKey || e.altKey || !$('#modal').hidden) return;
  if (S.hangmanOpen) {
    const L = e.key.length === 1 ? e.key.toUpperCase() : '';
    if (/^[A-Z0-9]$/.test(L)) { e.preventDefault(); reply(runHangmanCmd('hangman-guess', L, { share: true })); }
    return;
  }
  if (S.screen !== 1) return;
  const k = e.key.toLowerCase(); let m = null;
  if (KEYROWS.includes(k) && k.length === 1) m = C.LETTER_MIDI[KEYROWS.indexOf(k)]; else if (DKEYS.includes(k) && k.length === 1) m = C.DIGIT_MIDI[DKEYS.indexOf(k)]; else if (k === ' ') { e.preventDefault(); addRest(); return; } else if (k === 'backspace' && S.recording) { S.song.msg = S.song.msg.slice(0, -1); redrawStaff(); return; }
  if (m != null) { tone(m); addChar(m); }
});

// ---------- boot
function applyPairLinkFromLocation() {
  const pairId = readPairId();
  if (!pairId) return false;
  // The invite link always wins, even if this phone already has another room saved,
  // and even if the app was already open when the #pair= hash arrived.
  S.st.pendingJoin = pairId;
  persist();
  history.replaceState(null, '', location.pathname);
  if (S.st.room === pairId && S.st.setupDone && S.pass) { restartSync(); return true; }
  openPairSetup(pairId);
  return true;
}
window.addEventListener('hashchange', () => { applyPairLinkFromLocation(); });
function boot() {
  render(); applyVol();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  reply('CipherSync V.2 ready. Type Help for the 5 states.');
  const h = location.hash;
  if (h.startsWith('#c=')) { const code = h.slice(1); history.replaceState(null, '', location.pathname); setTimeout(async () => { const r = await openCode(code); if (r) { reply(r.msg || r.title); play({ revealAll: false }); } }, 200); }
  else if (applyPairLinkFromLocation()) { /* invite link takes over */ }
  else if (S.st.pendingJoin && !S.st.setupDone) {
    openPairSetup(S.st.pendingJoin);
  } else {
    restartSync();
    if (needsSetup() && !S.st.pendingJoin) openSetup(1);
    else if (!needsSetup()) resumeInAppBots();
  }
}
window.__cs = { S, run, C, HM, addCipherBot, inviteUrl, onlineLabel };
boot();
