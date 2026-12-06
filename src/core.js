// CipherSync V.2 core: pure logic (no DOM). Shared by the app and the Node tests.
export const VERSION = '2.0';
export const CODE_PREFIX = 'GTv2.';

// ---- Fixed preview staff (spec core rule 3). Stored exactly as given; never edited.
export const PREVIEW_NOTES = Object.freeze('G3 D6 A#4 A6 G6 F#4 D3 C4 F#4 A#4 A#5 F#4 D6 A#4 C4 G3 C4 F#4 A#5'.split(' '));
export const PREVIEW_LETTERS = 'THEMIDNIGHTTRAINTOGEORGIA'; // the 25 letters from the spec
export const PREVIEW_TITLE = 'THE MIDNIGHT TRAIN TO GEORGIA';

const PC = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const DIA = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
export function noteName(midi) { return PC[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1); }
export function nameToMidi(n) {
  const m = /^([A-G]#?)(-?\d)$/.exec(n); if (!m) throw new Error('bad note ' + n);
  return PC.indexOf(m[1]) + (Number(m[2]) + 1) * 12;
}
export function staffStep(midi) { return (Math.floor(midi / 12) - 1) * 7 + DIA[((midi % 12) + 12) % 12]; }
export function isSharp(midi) { return PC[((midi % 12) + 12) % 12].includes('#'); }
export const freq = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

// ---- Fixed alphabet table (D7): G harmonic minor (G A A# C D D# F#), the scale the preview notes live in.
// A..Z = 26 ascending scale notes from D3 to A6 (the preview's own lowest and highest notes).
// 0..9 = the 10 scale notes descending from C3. Space = rest. Never changes.
const SCALE = [0, 2, 3, 5, 7, 8, 11]; // semitones from G: G A A# C D D# F#
function scaleMidis(fromMidi, count, dir) {
  const out = []; let m = fromMidi;
  while (out.length < count) {
    const rel = (((m - 55) % 12) + 12) % 12; // G = 55 (G3)
    if (SCALE.includes(rel)) out.push(m);
    m += dir;
  }
  return out;
}
const LET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const DIG = '0123456789';
export const LETTER_MIDI = scaleMidis(50, 26, 1);              // D3 .. A6
export const DIGIT_MIDI = scaleMidis(48, 10, -1);              // C3 down
export const CHARS = LET + DIG;
export const CHAR_MIDI = [...LETTER_MIDI, ...DIGIT_MIDI];
const c2m = new Map([...CHARS].map((c, i) => [c, CHAR_MIDI[i]]));
const m2c = new Map([...CHARS].map((c, i) => [CHAR_MIDI[i], c]));
export const charToMidi = (c) => c2m.get(c);
export const midiToChar = (m) => m2c.get(m);

export function normalizeMessage(s) {
  return String(s || '').toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
}

// Token: { midi: number | -1 (rest), lbl: string }  lbl = letters shown under the note
export function tokensFromMessage(msg) {
  return [...normalizeMessage(msg)].map((c) => (c === ' ' ? { midi: -1, lbl: ' ' } : { midi: c2m.get(c), lbl: c }));
}
// The preview: the 19 spec notes exactly; the 25 spec letters are spread in order across the 19 notes.
export function previewTokens() {
  const n = PREVIEW_NOTES.length, L = PREVIEW_LETTERS.length;
  return PREVIEW_NOTES.map((nm, i) => {
    const a = Math.floor((i * L) / n), b = Math.floor(((i + 1) * L) / n);
    return { midi: nameToMidi(nm), lbl: PREVIEW_LETTERS.slice(a, b) };
  });
}
export function songTokens(song) { return song && song.preview ? previewTokens() : tokensFromMessage(song ? song.msg : ''); }
export const tokensToText = (tokens) => tokens.map((t) => t.lbl).join('');

// ---- base64url
export function b64uEnc(bytes) {
  let s = ''; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function b64uDec(str) {
  const s = str.replace(/-/g, '+').replace(/_/g, '/'); const pad = s + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(pad); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out;
}

// ---- Encryption (D4/D5): AES-GCM-256, PBKDF2-SHA256 250k rounds, 16-byte salt, 12-byte IV.
export const PBKDF2_ROUNDS = 250000;
async function deriveKey(pass, salt, usage) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: PBKDF2_ROUNDS, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, usage);
}
export async function encryptSong(song, pass) {
  const payload = { v: 2, t: song.title || '', m: normalizeMessage(song.msg), a: song.artist || '', g: song.genre || '' };
  if (song.preview) payload.p = 1;
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pass, salt, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(payload))));
  const out = new Uint8Array(1 + 16 + 12 + ct.length); out[0] = 2; out.set(salt, 1); out.set(iv, 17); out.set(ct, 29);
  return CODE_PREFIX + b64uEnc(out);
}
export async function encryptBox(extra, pass) {
  const payload = { v: 2, t: extra.t || '', m: normalizeMessage(extra.m || 'HANGMAN'), a: extra.a || '', g: extra.g || '' };
  if (extra.hm) payload.hm = extra.hm;
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pass, salt, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(payload))));
  const out = new Uint8Array(1 + 16 + 12 + ct.length); out[0] = 2; out.set(salt, 1); out.set(iv, 17); out.set(ct, 29);
  return CODE_PREFIX + b64uEnc(out);
}
export class CodeError extends Error {}
export function extractCode(text) {
  const t = String(text || '').trim();
  const m = /#c=([A-Za-z0-9_\-.]+)/.exec(t); return (m ? m[1] : t).replace(/\s+/g, '');
}
export function isForeignCode(text) { const c = extractCode(text); return !c.startsWith(CODE_PREFIX) && /^[A-Za-z0-9_\-]{40,}$/.test(c); }
export async function decryptCode(code, pass) {
  code = extractCode(code);
  if (!code.startsWith(CODE_PREFIX)) throw new CodeError("Can't open this code. It wasn't made by CipherSync V.2.");
  let bytes; try { bytes = b64uDec(code.slice(CODE_PREFIX.length)); } catch { throw new CodeError("Can't open this code."); }
  if (bytes.length < 29 + 16 || bytes[0] !== 2) throw new CodeError("Can't open this code.");
  try {
    const key = await deriveKey(pass, bytes.slice(1, 17), ['decrypt']);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(17, 29) }, key, bytes.slice(29));
    const p = JSON.parse(new TextDecoder().decode(pt));
    if (p.v !== 2 || typeof p.m !== 'string') throw 0;
    return { title: p.t || 'Untitled', msg: normalizeMessage(p.m), artist: p.a || '', genre: p.g || '', preview: !!p.p, hm: p.hm || null };
  } catch { throw new CodeError("Can't open this code."); }
}


// ---- Relay self-join material. A P-256 keypair is made on the device. The private
// key is wrapped with the team passphrase (same AES-GCM / PBKDF2 as song codes) and
// stored on the server next to the public key. The server can check a signature
// without ever seeing the passphrase or the private key.
export const JOIN_WRAP_PREFIX = 'CBj1.';
const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' };
const ECDSA_SIGN = { name: 'ECDSA', hash: 'SHA-256' };

export async function encryptBytes(plain, pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pass, salt, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  const out = new Uint8Array(1 + 16 + 12 + ct.length); out[0] = 2; out.set(salt, 1); out.set(iv, 17); out.set(ct, 29);
  return JOIN_WRAP_PREFIX + b64uEnc(out);
}
export async function decryptBytes(blob, pass) {
  const s = String(blob || '');
  if (!s.startsWith(JOIN_WRAP_PREFIX)) throw new CodeError("Can't open this code.");
  let bytes; try { bytes = b64uDec(s.slice(JOIN_WRAP_PREFIX.length)); } catch { throw new CodeError("Can't open this code."); }
  if (bytes.length < 29 + 16 || bytes[0] !== 2) throw new CodeError("Can't open this code.");
  try {
    const key = await deriveKey(pass, bytes.slice(1, 17), ['decrypt']);
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(17, 29) }, key, bytes.slice(29)));
  } catch { throw new CodeError("Can't open this code."); }
}

export async function makeJoinMaterial(pass) {
  if (!pass || String(pass).length < 4) throw new Error('Passphrase required.');
  const kp = await crypto.subtle.generateKey(ECDSA, true, ['sign', 'verify']);
  const publicJwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
  const privateJwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  const wrapped = await encryptBytes(new TextEncoder().encode(JSON.stringify(privateJwk)), pass);
  return { alg: 'ECDSA-P256', publicJwk: { kty: 'EC', crv: 'P-256', x: publicJwk.x, y: publicJwk.y }, wrapped };
}

export function joinProofBytes(room, nonce, name) {
  return new TextEncoder().encode(`self-join-v1|${room}|${nonce}|${name}`);
}

export async function signJoinProof(wrapped, pass, room, nonce, name) {
  const raw = await decryptBytes(wrapped, pass);
  let jwk; try { jwk = JSON.parse(new TextDecoder().decode(raw)); } catch { throw new CodeError("Can't open this code."); }
  const key = await crypto.subtle.importKey('jwk', jwk, ECDSA, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign(ECDSA_SIGN, key, joinProofBytes(room, nonce, name)));
  return b64uEnc(sig);
}

export async function verifyJoinProof(publicJwk, room, nonce, name, sigB64) {
  try {
    if (!publicJwk || publicJwk.kty !== 'EC' || publicJwk.crv !== 'P-256' || !publicJwk.x || !publicJwk.y || publicJwk.d) return false;
    const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: publicJwk.x, y: publicJwk.y }, ECDSA, false, ['verify']);
    return await crypto.subtle.verify(ECDSA_SIGN, key, b64uDec(String(sigB64 || '')), joinProofBytes(room, nonce, name));
  } catch { return false; }
}

// ---- Standard MIDI File (D12). Type 0, 480 ticks per quarter, one note per token, letters as lyric events.
const PPQ = 480;
const vlq = (n) => { const b = [n & 127]; while ((n >>= 7)) b.unshift((n & 127) | 128); return b; };
const str = (s) => [...new TextEncoder().encode(s)];
export function tokensToMidi(tokens, title = 'CipherSync') {
  const ev = []; let delta = 0;
  const push = (d, bytes) => { ev.push(...vlq(d), ...bytes); };
  const meta = (type, data) => [0xff, type, ...vlq(data.length), ...data];
  push(0, meta(0x03, str(title.slice(0, 60))));
  push(0, meta(0x51, [0x07, 0xa1, 0x20])); // 120 bpm
  push(0, [0xc0, 0]);
  for (const t of tokens) {
    if (t.midi < 0) { // rest: marker lyric + a quarter of silence
      push(delta, meta(0x05, str(' '))); delta = PPQ; continue;
    }
    if (t.lbl) { push(delta, meta(0x05, str(t.lbl))); delta = 0; }
    push(delta, [0x90, t.midi, 90]); push(Math.round(PPQ * 0.9), [0x80, t.midi, 0]); delta = PPQ - Math.round(PPQ * 0.9);
  }
  push(delta, meta(0x2f, []));
  const track = new Uint8Array(ev);
  const out = new Uint8Array(14 + 8 + track.length);
  out.set([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, PPQ >> 8, PPQ & 255]);
  out.set([0x4d, 0x54, 0x72, 0x6b, (track.length >>> 24) & 255, (track.length >>> 16) & 255, (track.length >>> 8) & 255, track.length & 255], 14);
  out.set(track, 22); return out;
}
export function midiToTokens(buf) {
  const d = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const u32 = (i) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
  if (d.length < 14 || u32(0) !== 0x4d546864) throw new Error('Not a MIDI file.');
  const ntrk = (d[10] << 8) | d[11]; const ppq = (d[12] << 8) | d[13]; if (ppq & 0x8000) throw new Error('SMPTE MIDI not supported.');
  let p = 14; const events = []; // {t, kind:'on'|'off'|'lyric', midi?, text?}
  for (let k = 0; k < ntrk && p + 8 <= d.length; k++) {
    if (u32(p) !== 0x4d54726b) break; const len = u32(p + 4); let i = p + 8; const end = Math.min(i + len, d.length); let t = 0, run = 0;
    while (i < end) {
      let v = 0, b; do { b = d[i++]; v = (v << 7) | (b & 127); } while (b & 128 && i < end); t += v;
      let st = d[i]; if (st & 128) { i++; if (st < 0xf0) run = st; } else st = run;
      if (st === 0xff) { const type = d[i++]; let l = 0, bb; do { bb = d[i++]; l = (l << 7) | (bb & 127); } while (bb & 128); if (type === 0x05) events.push({ t, kind: 'lyric', text: new TextDecoder().decode(d.slice(i, i + l)) }); i += l; if (type === 0x2f) break; }
      else if (st === 0xf0 || st === 0xf7) { let l = 0, bb; do { bb = d[i++]; l = (l << 7) | (bb & 127); } while (bb & 128); i += l; }
      else { const hi = st & 0xf0; const a = d[i++], c = (hi === 0xc0 || hi === 0xd0) ? 0 : d[i++]; if ((st & 0x0f) !== 9) { if (hi === 0x90 && c > 0) events.push({ t, kind: 'on', midi: a }); else if (hi === 0x80 || (hi === 0x90 && c === 0)) events.push({ t, kind: 'off', midi: a }); } else if (hi === 0x90 && c > 0) events.push({ t, kind: 'on', midi: a }); else if (hi === 0x80 || hi === 0x90) events.push({ t, kind: 'off', midi: a }); }
    }
    p += 8 + len;
  }
  events.sort((x, y) => x.t - y.t);
  const tokens = []; let lastEnd = null, pendingLyric = '', approx = 0, hadLyrics = false;
  const open = new Map();
  for (const e of events) {
    if (e.kind === 'lyric') { hadLyrics = true; if (e.text === ' ') { if (tokens.length && tokens[tokens.length - 1].midi !== -1) tokens.push({ midi: -1, lbl: ' ' }); } else pendingLyric = e.text; continue; }
    if (e.kind === 'off') { if (open.has(e.midi)) { lastEnd = e.t; open.delete(e.midi); } continue; }
    // note on
    if (!hadLyrics && lastEnd !== null && e.t - lastEnd >= ppq * 0.5 && tokens.length && tokens[tokens.length - 1].midi !== -1) tokens.push({ midi: -1, lbl: ' ' });
    open.set(e.midi, e.t);
    let m = e.midi, lbl = pendingLyric; pendingLyric = '';
    if (!m2c.has(m)) { // not on the V2 table: snap to the nearest table note, mark approximate
      let best = CHAR_MIDI[0]; for (const c of LETTER_MIDI) if (Math.abs(c - m) < Math.abs(best - m)) best = c; m = best; approx++; lbl = ''; }
    if (!lbl) lbl = m2c.get(m);
    tokens.push({ midi: m, lbl });
  }
  while (tokens.length && tokens[tokens.length - 1].midi === -1) tokens.pop();
  return { tokens, approx, hadLyrics };
}

// ---- Mic pitch (autocorrelation) -> nearest letter note
export function detectPitch(buf, sampleRate) {
  let e0 = 0; for (let i = 0; i < buf.length; i++) e0 += buf[i] * buf[i];
  if (Math.sqrt(e0 / buf.length) < 0.012) return -1;
  const minLag = Math.floor(sampleRate / 2000), maxLag = Math.min(Math.floor(sampleRate / 100), 1000), n = Math.min(buf.length, 2048);
  const c = new Float32Array(maxLag + 2); let max = 0;
  for (let lag = minLag; lag <= maxLag + 1; lag++) { let v = 0; for (let i = 0; i < n - lag; i++) v += buf[i] * buf[i + lag]; c[lag] = v; if (v > max) max = v; }
  if (max < 0.3 * e0) return -1;
  for (let lag = minLag + 1; lag <= maxLag; lag++) if (c[lag] >= 0.85 * max && c[lag] >= c[lag - 1] && c[lag] >= c[lag + 1]) {
    const y0 = c[lag - 1], y1 = c[lag], y2 = c[lag + 1]; const d = y0 - 2 * y1 + y2; const shift = d ? (0.5 * (y0 - y2)) / d : 0; // parabolic refine
    return sampleRate / (lag + shift);
  }
  return -1;
}
export function nearestLetterMidi(hz) {
  const m = 69 + 12 * Math.log2(hz / 440); let best = LETTER_MIDI[0];
  for (const c of LETTER_MIDI) if (Math.abs(c - m) < Math.abs(best - m)) best = c; return best;
}

// ---- The 50 command table (spec 3.5 replies)
export const STATES = [
  ['HOME', 'main menu'], ['PLAY / RECORD', 'staff, record and play'], ['SHARE', 'send the code, link or MIDI'],
  ['LIBRARY', 'saved songs'], ['SETTINGS', 'mute, volume, sync, theme'],
];
export function parseCommand(raw) {
  const t = String(raw || '').trim().replace(/\s+/g, ' '); const l = t.toLowerCase().replace(/[.!]+$/, '');
  const arg = (re) => { const m = re.exec(t); return m ? (m[1] || '').trim() : null; };
  if (l === 'the midnight train to georgia') return { cmd: 'preview-title' };
  if (l === 'v.2 ready' || l === 'v2 ready') return { cmd: 'ready' };
  const simple = { record: 'record', stop: 'stop', share: 'share', play: 'play', listen: 'listen', 'copy code': 'copy', 'new song': 'new', help: 'help', library: 'library', settings: 'settings',
    mute: 'mute', unmute: 'unmute', 'full message': 'full', 'preview only': 'preview', 'export midi': 'export', 'import midi': 'import', 'sync status': 'syncstatus', 'one user only': 'single',
    'clear screen': 'clear', reload: 'reload', about: 'about', version: 'version', update: 'update', 'bug report': 'bug', feedback: 'feedback', 'send to all': 'sendall',
    'send to specific user': 'sendto', 'group mode': 'group', 'private mode': 'private', 'dark mode': 'dark', 'light mode': 'light', 'high contrast': 'hc', 'normal theme': 'normal',
    'enable recording': 'rec-on', 'disable recording': 'rec-off', 'enable sync': 'sync-on', 'disable sync': 'sync-off', 'save song': 'save', 'load song': 'load', 'delete song': 'delete',
    'rename song': 'rename', 'search library': 'search', 'filter by genre': 'genre', 'filter by artist': 'artist', logout: 'logout', login: 'login',
    'hangman cipher': 'hangman', 'new hangman game': 'hangman-new', restart: 'hangman-new', 'restart hangman': 'hangman-new',
    'give up': 'hangman-giveup', 'lives left': 'hangman-lives', 'hangman status': 'hangman-status', status: 'hangman-status',
    win: 'hangman-win', lose: 'hangman-lose' };
  if (simple[l]) return { cmd: simple[l] };
  let a;
  if ((a = arg(/^guess\s+([a-z0-9])$/i)) !== null) return { cmd: 'hangman-guess', arg: a.toUpperCase() };
  if (l === 'guess') return { cmd: 'hangman-guess', arg: '' };
  if ((a = arg(/^volume\s+(\d{1,3})\s*%?$/i)) !== null) return { cmd: 'volume', arg: Math.max(0, Math.min(100, Number(a))) };
  if ((a = arg(/^bug report\s+(.+)$/i)) !== null) return { cmd: 'bug', arg: a };
  if ((a = arg(/^feedback\s+(.+)$/i)) !== null) return { cmd: 'feedback', arg: a };
  if ((a = arg(/^send to (?!all$)(.+)$/i)) !== null) return { cmd: 'sendto', arg: a };
  if ((a = arg(/^(?:save song|save)\s+(.+)$/i)) !== null) return { cmd: 'save', arg: a };
  if ((a = arg(/^(?:load song|load)\s+(.+)$/i)) !== null) return { cmd: 'load', arg: a };
  if ((a = arg(/^(?:delete song|delete)\s+(.+)$/i)) !== null) return { cmd: 'delete', arg: a };
  if ((a = arg(/^(?:rename song|rename)\s+(.+)$/i)) !== null) return { cmd: 'rename', arg: a };
  if ((a = arg(/^(?:search library|search)\s+(.+)$/i)) !== null) return { cmd: 'search', arg: a };
  if ((a = arg(/^filter by genre\s+(.+)$/i)) !== null) return { cmd: 'genre', arg: a };
  if ((a = arg(/^filter by artist\s+(.+)$/i)) !== null) return { cmd: 'artist', arg: a };
  if ((a = arg(/^login\s+(.+)$/i)) !== null) return { cmd: 'login', arg: a };
  if (/^(save|load|delete|rename|search)$/i.test(t)) return { cmd: l };
  return { cmd: 'other', text: t };
}
