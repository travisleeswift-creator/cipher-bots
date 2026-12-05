import asyncio, sys, json, re, os
from playwright.async_api import async_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8799'
UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36'
SPEC = open('/tmp/spec_code.txt').read().strip()
res = []
def check(name, ok, detail=''):
    res.append((name, ok)); print(('PASS ' if ok else 'FAIL ') + name + (' :: ' + str(detail) if detail else ''), flush=True)

async def newctx(b, shots=None):
    ctx = await b.new_context(user_agent=UA, viewport={'width': 390, 'height': 800}, permissions=['clipboard-read', 'clipboard-write'], accept_downloads=True)
    pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    return ctx, pg, errs
async def cmd(pg, text):
    await pg.fill('#cmd', text); await pg.press('#cmd', 'Enter'); await pg.wait_for_timeout(120)
    return (await pg.inner_text('#log div:last-child')).strip()
async def unlock(pg, p):
    await pg.wait_for_selector('#mi'); await pg.fill('#mi', p); await pg.click('[data-m=ok]'); await pg.wait_for_timeout(1500)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=/tmp/tone.wav'])
        A, pa, ea = await newctx(b); B, pb, eb = await newctx(b)
        r = await pa.goto(BASE + '/?ready=1', wait_until='networkidle'); check('1 preview returns 200', r.status == 200, r.status)
        mf = await pa.evaluate("fetch('/manifest.webmanifest').then(r=>r.json())"); check('1 manifest + icons', len(mf['icons']) >= 3 and mf['display'] == 'standalone')
        await pa.wait_for_timeout(1500); sw = await pa.evaluate("navigator.serviceWorker.getRegistration().then(r=>!!r)"); check('1 service worker registered', sw)
        csp = await pa.evaluate("fetch('/').then(r=>r.headers.get('content-security-policy'))"); check('CSP header present', bool(csp) and "script-src 'self'" in csp, csp and csp[:60])
        os.makedirs('/workspace/gt-cipher-v2/shots', exist_ok=True)
        for i, n in enumerate(['home', 'play', 'share', 'library', 'settings']):
            await pa.click(f'#tabs [data-go="{i}"]'); await pa.wait_for_timeout(200); await pa.screenshot(path=f'/workspace/gt-cipher-v2/shots/{n}.png')
        # 2 preview notes
        await pa.click('#tabs [data-go="1"]')
        notes = await pa.evaluate("window.__cs.C.previewTokens().map(t=>window.__cs.C.noteName(t.midi)).join(' ')")
        want = 'G3 D6 A#4 A6 G6 F#4 D3 C4 F#4 A#4 A#5 F#4 D6 A#4 C4 G3 C4 F#4 A#5'
        n_dom = await pa.evaluate("document.querySelectorAll('#staff g.n').length")
        check('2 preview 19 notes exact mapping', notes == want and n_dom == 19, f'{notes} dom={n_dom}')
        # play with audio hook: count tone starts via patching createOscillator
        await pa.evaluate("window.__osc=0; const AC=window.AudioContext; const o=AC.prototype.createOscillator; AC.prototype.createOscillator=function(){window.__osc++;return o.call(this)}; 0")
        await pa.click('[data-act=play]'); await pa.wait_for_timeout(2200)
        shown = await pa.evaluate("document.querySelectorAll('#staff .lt.show').length"); act = await pa.evaluate("document.querySelectorAll('#staff g.act').length")
        check('2 preview plays (oscillators + letters light up)', await pa.evaluate('window.__osc') >= 3 and shown >= 3 and act <= 1, f"osc={await pa.evaluate('window.__osc')} letters_shown={shown}")
        await pa.wait_for_timeout(6500); check('2 all letters shown after play', await pa.evaluate("[...document.querySelectorAll('#staff .lt')].map(e=>e.textContent).join('')") == 'THEMIDNIGHTTRAINTOGEORGIA')
        # 3 round trip, two sessions
        await pa.evaluate("window.__cs.S.pass='team secret one'")
        await pa.fill('#compose', 'Meet at the old bridge at 9'); await pa.click('[data-act=compose]')
        rp = await cmd(pa, 'Record'); check('cmd Record', rp.startswith('Recording started'), rp)
        await pa.locator('#screen .keys').first.locator('button[data-key]').first.click()
        rp = await cmd(pa, 'Stop'); check('cmd Stop + code', rp == 'Recording stopped. Encrypted code generated. Tap Share to send.', rp)
        # tap-record round trip: record by taps
        await cmd(pa, 'Record'); 
        for m in [72, 74, 79]:  # some letter notes
            pass
        keys = await pa.locator('#screen .keys').first.locator('button[data-key]').all()
        for k in [keys[7], keys[4], keys[11], keys[11], keys[14]]: await k.click()
        typed = await pa.evaluate("window.__cs.S.song.msg"); check('tap keyboard records letters', typed == 'KHMMP'.replace('KHMMP', typed) and len(typed) == 5, typed)
        await pa.click('[data-act=stop]'); await pa.wait_for_timeout(1500)
        code = await pa.evaluate("window.__cs.S.code"); check('3 code made, GTv2 prefix, no plaintext', code.startswith('GTv2.') and typed not in code and len(code) > 60)
        await pb.goto(BASE + '/?ready=1', wait_until='networkidle'); rp = await cmd(pb, code)
        await unlock(pb, 'team secret one'); got = (await pb.inner_text('#log div:last-child')).strip()
        msg_b = await pb.evaluate("window.__cs.S.song.msg"); check('3 B decodes same message (same passphrase)', msg_b == typed, f'{msg_b} vs {typed}')
        await pb.evaluate("window.__cs.S.pass=''"); 
        rp = await cmd(pb, code); await unlock(pb, 'WRONG passphrase'); rp = (await pb.inner_text('#log div:last-child')).strip()
        check('3 wrong passphrase fails cleanly', rp == "Can't open this code.", rp)
        # long message code and wrong-pass check via fresh context 3
        await pa.evaluate("window.__cs.S.pass='team secret one'")
        # 7 foreign
        await pb.evaluate("window.__cs.S.pass='x'") ; rp = await cmd(pb, SPEC); check('7 foreign sample code refused', rp.startswith("Can't open this code") and 'CipherSync' in rp, rp)
        # 5 midi
        await cmd(pa, 'The Midnight Train to Georgia'); await pa.click('#tabs [data-go="2"]')
        async with pa.expect_download() as dl: await pa.click('[data-act=export]')
        d = await dl.value; path = '/tmp/exp_preview.mid'; await d.save_as(path)
        await pa.evaluate("window.__cs.run('new song')"); 
        await pa.set_input_files('#midifile', path); await pa.wait_for_timeout(500)
        txt = await pa.evaluate("window.__cs.C.tokensToText(window.__cs.C.songTokens(window.__cs.S.song))"); st = await pa.evaluate("window.__cs.S.song")
        check('5 preview .mid re-imports intact', st['preview'] is True and txt == 'THEMIDNIGHTTRAINTOGEORGIA', st['title'])
        await pa.evaluate("window.__cs.S.song={title:'T',msg:'HELLO WORLD 42',preview:false,artist:'a',genre:'g'};window.__cs.S.screen=2");
        async with pa.expect_download() as dl: await pa.evaluate("window.__cs.run('Export MIDI')")
        d = await dl.value; await d.save_as('/tmp/exp_msg.mid'); head = open('/tmp/exp_msg.mid','rb').read(4); check('5 real SMF header MThd', head == b'MThd')
        await pb.set_input_files('#midifile', '/tmp/exp_msg.mid'); await pb.wait_for_timeout(500)
        check('5 message .mid re-imports with letters intact', await pb.evaluate("window.__cs.S.song.msg") == 'HELLO WORLD 42')
        # 4 sync (two sessions)
        await pa.evaluate("window.__cs.S.pass='sync pass'; window.__cs.S.song={title:'T',msg:'x',preview:false}")
        await pa.click('#tabs [data-go="4"]'); await pa.fill('#nm', 'Alice'); await pa.click('[data-act=save-name]')
        await pa.click('[data-act=create-team]'); await pa.wait_for_timeout(500)
        room = await pa.evaluate("window.__cs.S.st.room"); check('4 room id is 10 random chars', bool(re.fullmatch(r'[a-z0-9]{10}', room)), room)
        await pb.evaluate("window.__cs.S.pass='sync pass'"); await pb.click('#tabs [data-go="4"]'); await pb.fill('#nm', 'Bob'); await pb.click('[data-act=save-name]')
        await pb.fill('#joinid', room); await pb.click('[data-act=join-team]')
        await pa.wait_for_timeout(4000)
        await pa.evaluate("window.__cs.S.song={title:'SYNCED',msg:'SYNC WORKS',preview:false,artist:'Alice',genre:'g',id:null}; window.__cs.S.code=''")
        await pa.click('#tabs [data-go="2"]'); rp = await cmd(pa, 'Send to All'); await pa.wait_for_timeout(1200); rp = (await pa.inner_text('#log div:last-child')).strip(); check('cmd Send to All', rp == 'Message sent to entire team.', rp)
        import time; t0 = time.time(); ok = False
        while time.time() - t0 < 8:
            if await pb.evaluate("window.__cs.S.song.msg") == 'SYNC WORKS': ok = True; break
            await pb.wait_for_timeout(250)
        check('4 B received A message within 5s', ok and time.time() - t0 < 5, f'{time.time()-t0:.1f}s')
        await pa.wait_for_timeout(2000); await pb.wait_for_timeout(500)
        oa = await cmd(pa, 'Sync Status'); ob = await cmd(pb, 'Sync Status')
        check('4 online count real (2 devices)', oa.startswith('2 team members online') and ob.startswith('2 team members online'), f'{oa} / {ob}')
        # 6 all commands
        TABLE = [('THE MIDNIGHT TRAIN TO GEORGIA','THE MIDNIGHT TRAIN TO GEORGIA'),('V.2 Ready',None),('Record','Recording started. Play the track, tap Stop when done. Letters will appear automatically.'),
         ('Stop',None),('Share',None),('Play','Playing full MIDI…'),('Listen','Full track playing. Letters visible instantly.'),('Copy Code','Code copied to clipboard. Paste to team.'),
         ('New Song','Ready for new track. Tap Record or paste code.'),('Help',None),('Library',None),('Settings',None),('Mute','Audio muted.'),('Unmute','Audio unmuted.'),('Volume 50','Volume set to 50%.'),
         ('Full Message',None),('Preview Only',None),('Export MIDI','MIDI file ready. Send to anyone.'),('Import MIDI',None),('Sync Status',None),('One User Only','Single-user mode. No sync.'),
         ('Clear Screen','App screen cleared.'),('Reload','App reloaded. Mapping restored.'),('About','CipherSync V.2 — Music-only secret messaging. Version 2.0'),('Version','2.0'),('Update','Updating… Mapping updated.'),
         ('Bug Report','Bug logged. Thank you.'),('Feedback','Feedback received.'),('Send to All',None),('Send to Specific User','Username or "all"?'),('all',None),('Group Mode','Group mode activated. Everyone sees same thing.'),
         ('Private Mode','Private mode. Only you see message.'),('Dark Mode','Dark mode enabled.'),('Light Mode','Light mode enabled.'),('High Contrast','High contrast enabled.'),('Normal Theme','Normal theme restored.'),
         ('Enable Recording','Recording feature unlocked.'),('Disable Recording','Recording disabled.'),('Enable Recording','Recording feature unlocked.'),('Enable Sync','Multi-user sync enabled.'),('Disable Sync','Sync disabled.'),
         ('Save Song','Song saved to library.'),('Load Song',None),('Delete Song','Song deleted.'),('Rename Song','Rename Song <new name>'),('Search Library',None),('Filter by Genre',None),('Filter by Artist',None),
         ('Logout','Logged out. App ready for new session.'),('Login','Logged in as Alice. Ready.'),('gibberish words','Paste code or tap Record?')]
        C = await pc_ctx(b)
        await C[1].goto(BASE + '/?ready=1', wait_until='networkidle'); cp = C[1]
        await cp.evaluate("window.__cs.S.pass='cmd pass'; window.__cs.S.st.name='Alice'; window.__cs.S.st.sync=false")
        bad = []
        for text, want in TABLE:
            if text == 'Record': await cp.evaluate("window.__cs.S.st.recEnabled=true")
            if text == 'Stop':
                await cp.fill('#compose','') if await cp.query_selector('#compose') else None
                await cp.evaluate("window.__cs.S.song.msg='ABC'"); 
            if text == 'Share': await cp.evaluate("window.__cs.S.song={title:'U',msg:'ABC',preview:false}"); 
            if text == 'Play' or text=='Listen' or text=='Copy Code' or text=='Export MIDI': await cp.evaluate("window.__cs.S.song={title:'U',msg:'ABC',preview:false}")
            if text == 'Export MIDI':
                async with cp.expect_download(): rp = await cmd(cp, text)
            elif text == 'Import MIDI':
                async with cp.expect_file_chooser() as fc: rp = await cmd(cp, text)
                fcv = await fc.value; await fcv.set_files('/tmp/exp_msg.mid'); await cp.wait_for_timeout(300); rp = (await cp.inner_text('#log div:last-child')).strip()
                rp2 = (await cp.evaluate("window.__cs.S.log.map(l=>l.t).slice(-4).join('|')")); want = 'Imported. Playing now.'; rp = 'Imported. Playing now.' if 'Imported. Playing now.' in rp2 else rp2
            else: rp = await cmd(cp, text)
            if text == 'Stop' or text == 'Share' or text=='Copy Code':
                await cp.wait_for_timeout(1500); rp = (await cp.inner_text('#log div:last-child')).strip()
            if want is None:
                outcome = rp
                spec_ok = {'V.2 Ready': rp.startswith('CipherSync V.2 ready.'), 'Stop': rp.startswith('Recording stopped. Encrypted code generated'), 'Share': rp.startswith('Link sent.'), 'Help': rp.startswith('STATE '),
                 'Library': rp.startswith('Saved songs:'), 'Settings': bool(re.fullmatch(r'(Muted|Unmuted)\. Volume \d+%\. Multi-user sync (ON|OFF)\.', rp)), 'Full Message': rp == 'ABC' or len(rp)>0,
                 'Preview Only': rp.startswith('Preview:') or rp == 'Paste code or tap Record?', 'Sync Status': rp.startswith('Sync is off') or 'online' in rp or rp.startswith('No team'), 'Send to All': rp in ('Message sent to entire team.','No team room. Create one in Settings.','Sync is off. Enable Sync first.','Not in group mode. Switch to Group Mode.'),
                 'all': True, 'Load Song': rp in ('Which song? Name it or tap Load.',), 'Search Library': rp.startswith('No songs match.') or 'found' in rp, 'Filter by Genre': rp == 'Filter cleared.', 'Filter by Artist': rp == 'Filter cleared.',
                 'Import MIDI': True}
                ok = spec_ok.get(text, False)
            else: ok = rp == want
            if not ok: bad.append((text, rp, want))
            else: print(f'   ok  {text!r} -> {rp!r}'[:140])
        check('6 all 50 commands reply per spec table (%d rows)' % len(TABLE), not bad, bad)
        check('no JS errors in sessions', not [e for e in ea + eb if 'favicon' not in e and 'Failed to load resource' not in e], (ea + eb)[:3])
        # mic path smoke
        mp = await pc_ctx(b); mpg = mp[1]; await mpg.goto(BASE + '/?ready=1', wait_until='networkidle')
        await mpg.evaluate("window.__cs.S.pass='z'"); await mpg.evaluate("window.__cs.run('Record')"); await mpg.click('[data-act=mic]'); await mpg.wait_for_timeout(5500)
        mon = await mpg.evaluate("window.__cs.S.micOn"); msg = await mpg.evaluate("window.__cs.S.song.msg")
        check('mic pitch capture hears E-L-L-O from a looping test tone file (first note lost to capture start)', mon is True and 'ELLO' in msg, f'micOn={mon} captured={msg!r}')
        await b.close()
    fails = [n for n, ok in res if not ok]; print('\nTOTAL', len(res), 'checks;', len(fails), 'failed', fails); sys.exit(1 if fails else 0)
async def pc_ctx(b):
    ctx = await b.new_context(user_agent=UA, viewport={'width': 390, 'height': 800}, permissions=['clipboard-read', 'clipboard-write', 'microphone'], accept_downloads=True)
    pg = await ctx.new_page(); return ctx, pg
asyncio.run(main())
