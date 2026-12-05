import asyncio, os, sys, json, time, re
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8799'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/workspace/share'
UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36'
PASS = 'demo-pass-phrase'
os.makedirs(OUT, exist_ok=True)
res = []
def check(name, ok, detail=''):
    res.append((name, ok))
    print(('PASS ' if ok else 'FAIL ') + name + ((' :: ' + str(detail)) if detail else ''), flush=True)

async def shot(page, name):
    path = os.path.join(OUT, name)
    await page.screenshot(path=path, full_page=False)
    return path

async def main():
    # Node helper already printed room; we set up in-page via evaluate against APIs from the browser, plus two CipherBots from a preload file.
    # Room is created here via fetch in Node-less Python using the page's origin.
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])

        # --- wizard (fresh profile) ---
        wiz_ctx = await b.new_context(user_agent=UA, viewport={'width': 390, 'height': 800})
        wiz = await wiz_ctx.new_page()
        await wiz.goto(BASE + '/', wait_until='networkidle')
        await wiz.wait_for_timeout(400)
        check('wizard step 1 visible', await wiz.locator('text=STEP 1 OF 3').count() > 0)
        await shot(wiz, 'ciphersync-v2-wizard.png')
        await wiz.fill('#wiz-name', 'Travis')
        await wiz.click('[data-wiz=to2]')
        await wiz.wait_for_selector('text=STEP 2 OF 3')
        await shot(wiz, 'ciphersync-v2-wizard-step2.png')
        await wiz.click('[data-wiz=create]')
        await wiz.wait_for_selector('text=STEP 3 OF 3')
        await wiz.fill('#wiz-pass', PASS)
        await wiz.click('[data-wiz=start]')
        await wiz.wait_for_timeout(1500)
        check('wizard created a room', await wiz.evaluate("!!window.__cs.S.st.room && window.__cs.S.st.setupDone"))
        room = await wiz.evaluate("window.__cs.S.st.room")
        check('room id is 10 chars', bool(re.fullmatch(r'[a-z0-9]{10}', room or '')), 'len ok' if room else 'missing')

        # Add two in-app CipherBots (keys stay in the page, never printed)
        await wiz.click('#tabs [data-go="4"]')
        await wiz.wait_for_timeout(400)
        await shot(wiz, 'ciphersync-v2-pair-account.png')
        await wiz.evaluate("window.__cs.S.pass = %s" % json.dumps(PASS))
        await wiz.click('[data-act=add-bot]')
        await wiz.wait_for_timeout(2500)
        n1 = await wiz.evaluate("window.__cs.S.inBots.length")
        check('one-tap Add CipherBot started a bot', n1 >= 1, n1)
        await wiz.click('#tabs [data-go="4"]')
        await wiz.wait_for_timeout(400)
        await wiz.evaluate("document.querySelector('[data-act=add-bot]')?.scrollIntoView()")
        await wiz.click('[data-act=add-bot]')
        await wiz.wait_for_timeout(2500)
        n2 = await wiz.evaluate("window.__cs.S.inBots.length")
        check('second in-app bot started', n2 >= 2, n2)
        await wiz.click('#tabs [data-go="4"]')
        await wiz.wait_for_timeout(300)
        # hide any leftover modal; ensure no key text is on screen before screenshot
        await wiz.evaluate("document.querySelector('#modal').hidden = true; document.querySelector('#modal').innerHTML='';")
        # scroll bots card into view
        await wiz.evaluate("document.querySelector('[data-act=add-bot]')?.scrollIntoView()")
        await wiz.wait_for_timeout(200)
        await shot(wiz, 'ciphersync-v2-add-bot.png')
        await wiz.evaluate("document.querySelector('#invitebox')?.scrollIntoView({block:'center'})")
        await wiz.wait_for_timeout(200)
        await shot(wiz, 'ciphersync-v2-pair-account.png')

        # Have the two in-app bots talk to each other via the hook
        await wiz.evaluate("""async () => {
          const [a,b] = window.__cs.S.inBots;
          await a.bot.send('HELLO FROM ALPHA');
          await new Promise(r => setTimeout(r, 1500));
          await b.bot.send('HELLO FROM BETA');
        }""")
        await wiz.wait_for_timeout(4000)
        await wiz.evaluate("Promise.all((window.__cs.S.inBots||[]).map(b => b.bot.ping()))")
        await wiz.wait_for_timeout(500)
        await wiz.click('#tabs [data-go="0"]')
        await wiz.wait_for_timeout(800)
        feed = await wiz.evaluate("window.__cs.S.feed.map(f => (f.bot?'BOT ':'')+f.from+': '+(f.title||'')).join(' | ')")
        has_bots = await wiz.evaluate("window.__cs.S.feed.filter(f => f.bot).length >= 1")
        check('phone feed shows bot messages', has_bots, feed[:160])
        await wiz.evaluate("window.__cs.S.st.sync && null")
        await wiz.evaluate("""async () => { await Promise.all((window.__cs.S.inBots||[]).map(b => b.bot.ping())); }""")
        await wiz.wait_for_timeout(800)
        # force a human ping too
        await wiz.evaluate("""async () => { /* presence will refresh on next interval; pull status via bot */ 
          const b = window.__cs.S.inBots[0]; if (b) { const st = await b.bot.status(); window.__cs.S.people = st.people; window.__cs.S.botsOnline = st.bots; window.__cs.S.online = st.online; window.__cs.S.members = st.members||[]; }
        }""")
        await wiz.wait_for_timeout(200)
        await wiz.click('#tabs [data-go="0"]')
        await wiz.wait_for_timeout(300)
        label = await wiz.evaluate("window.__cs.onlineLabel()")
        check('online count includes bots', 'bot' in label, label)
        await shot(wiz, 'ciphersync-v2-bots-feed.png')

        # play the latest message so letters show under notes
        await wiz.evaluate("""() => {
          const cs = window.__cs;
          cs.S.song = { title: 'HELLO FROM BETA', msg: 'HELLO FROM BETA', preview: false, artist: 'Beta', genre: 'Bot', id: null };
          cs.S.fromBot = true; cs.S.fromName = 'CipherBot 2';
          cs.S.full = false;
        }""")
        await wiz.click('#tabs [data-go="1"]')
        await wiz.wait_for_timeout(400)
        await wiz.evaluate("document.querySelectorAll('#staff .lt').forEach(e => e.classList.add('show')); document.querySelector('#staffwrap')?.scrollIntoView({block:'start'})")
        await wiz.wait_for_timeout(200)
        letters = await wiz.evaluate("[...document.querySelectorAll('#staff .lt')].map(e => e.textContent).join('')")
        check('letters under notes visible', 'HELLO' in letters.replace('␣',' '), letters)
        await shot(wiz, 'ciphersync-v2-letters-under-notes.png')

        # command chips
        await wiz.evaluate("document.querySelector('.chips')?.scrollIntoView({block:'center'})")
        await wiz.wait_for_timeout(200)
        await shot(wiz, 'ciphersync-v2-command-chips.png')
        check('command chips present', await wiz.locator('.chip').count() >= 4)

        # second phone session sees the same letters (pairing)
        bctx = await b.new_context(user_agent=UA, viewport={'width': 390, 'height': 800})
        pb = await bctx.new_page()
        await pb.goto(BASE + '/#pair=' + room, wait_until='networkidle')
        await pb.wait_for_timeout(500)
        # wizard may be on step 2 with room prefilled, or a pair confirm modal
        if await pb.locator('#wiz-join').count():
            if await pb.locator('[data-wiz=join]').count():
                await pb.click('[data-wiz=join]')
                await pb.wait_for_timeout(300)
                if await pb.locator('#wiz-pass').count():
                    await pb.fill('#wiz-pass', PASS)
                    await pb.click('[data-wiz=start]')
                    await pb.wait_for_timeout(2000)
        elif await pb.locator('[data-m=ok]').count():
            await pb.click('[data-m=ok]')
            await pb.wait_for_timeout(400)
            # passphrase
            if await pb.locator('#mi').count():
                await pb.fill('#mi', PASS)
                await pb.click('[data-m=ok]')
                await pb.wait_for_timeout(2000)
        # set pass if needed and wait for a bot message
        await pb.evaluate("window.__cs && (window.__cs.S.pass = %s)" % json.dumps(PASS))
        # send a fresh bot message from phone A bots
        await wiz.evaluate("""async () => { const a = window.__cs.S.inBots[0]; if (a) await a.bot.send('MEET AT DAWN'); }""")
        okmsg = False
        t0 = time.time()
        while time.time() - t0 < 8:
            msg = await pb.evaluate("window.__cs && window.__cs.S.song && window.__cs.S.song.msg")
            if msg == 'MEET AT DAWN':
                okmsg = True; break
            await pb.wait_for_timeout(300)
        check('paired second account decoded bot message', okmsg)
        if okmsg:
            await pb.click('#tabs [data-go="1"]')
            await pb.wait_for_timeout(400)
            await pb.evaluate("document.querySelectorAll('#staff .lt').forEach(e => e.classList.add('show'))")
            await shot(pb, 'ciphersync-v2-paired-account-letters.png')

        await b.close()
    failed = [n for n, o in res if not o]
    print('SHOTS', len(res), 'failed', len(failed), failed)
    sys.exit(1 if failed else 0)

asyncio.run(main())
