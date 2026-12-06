#!/usr/bin/env python3
"""Headless Hangman Cipher e2e at desktop 1366x768 and a phone viewport."""
import asyncio, sys, os
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8899'
SHOT = os.environ.get('HANGMAN_SHOT_DIR', '/workspace/share')
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
res = []

def check(name, ok, detail=''):
    res.append((name, bool(ok)))
    print(('PASS ' if ok else 'FAIL ') + name + ((' :: ' + str(detail)) if detail else ''), flush=True)

async def last_log(pg):
    return (await pg.locator('#log div').last.inner_text()).strip()

async def cmd(pg, text):
    await pg.fill('#cmd', text)
    await pg.press('#cmd', 'Enter')
    await pg.wait_for_timeout(180)
    return await last_log(pg)

async def scroll_hm(pg):
    await pg.evaluate("window.scrollTo(0,0); document.querySelector('.hm-card')?.scrollIntoView({block:'start'})")
    await pg.wait_for_timeout(120)

async def blur(pg):
    await pg.evaluate("document.activeElement && document.activeElement.blur(); document.body.click()")
    await pg.wait_for_timeout(80)

async def open_hangman_home(pg):
    await pg.goto(BASE + '/?ready=1', wait_until='networkidle')
    await pg.wait_for_selector('[data-act=hangman]')
    await pg.click('[data-act=hangman]')
    await pg.wait_for_selector('.hm-card, .hm-pattern, #hm-keys')
    await pg.wait_for_timeout(200)

async def run_desktop(b):
    ctx = await b.new_context(viewport={'width': 1366, 'height': 768})
    pg = await ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(BASE + '/?ready=1', wait_until='networkidle')
    await pg.wait_for_selector('#app, #tabs, [data-act=hangman]')
    home_btn = await pg.locator('[data-act=hangman]').count()
    check('desktop Home has Hangman Cipher button', home_btn >= 1, home_btn)
    reply = await last_log(pg)
    await pg.click('[data-act=hangman]')
    await pg.wait_for_selector('.hm-pattern')
    start_reply = await last_log(pg)
    check('desktop Hangman Cipher start reply',
          start_reply == 'Hangman mode activated for THE MIDNIGHT TRAIN TO GEORGIA. 5 lives. Tap a letter or type it.',
          start_reply)
    lives = await pg.inner_text('.hm-lives-n')
    check('desktop starts with 5 lives', '5 lives left' in lives, lives)
    pat = await pg.evaluate("document.querySelector('#hm-pattern').textContent")
    check('desktop start pattern has blanks and word gaps', '_' in pat and '   ' in pat, pat)
    keys = await pg.locator('#hm-keys [data-hm]').count()
    check('desktop on-screen A-Z keyboard', keys == 26, keys)
    staff_lbls = await pg.evaluate("[...document.querySelectorAll('#staff .lt')].map(e=>e.textContent).join('')")
    check('desktop staff starts with blanks under notes', '_' in staff_lbls and 'T' not in staff_lbls, staff_lbls[:40])
    os.makedirs(SHOT, exist_ok=True)
    await scroll_hm(pg); await pg.screenshot(path=os.path.join(SHOT, 'hangman-start.png'), full_page=False)

    # physical keyboard (laptop priority)
    await blur(pg)
    await pg.keyboard.press('KeyA')
    await pg.wait_for_timeout(200)
    typed = await last_log(pg)
    check('desktop physical keyboard Guess A is correct', typed == 'Correct! A highlighted.', typed)
    pat_a = await pg.evaluate("document.querySelector('#hm-pattern').textContent")
    check('desktop pattern reveals A', 'A' in pat_a, pat_a)

    # on-screen letter
    await pg.click('[data-hm=T]')
    await pg.wait_for_timeout(150)
    check('desktop on-screen T is correct', (await last_log(pg)) == 'Correct! T highlighted.')

    await pg.click('[data-hm=B]')
    await pg.wait_for_timeout(150)
    wrong = await last_log(pg)
    check('desktop wrong B loses a life', wrong == 'Wrong! 4 lives left.', wrong)

    # mid-game screenshot after a few more hits
    for L in 'EH':
        await pg.click(f'[data-hm={L}]')
        await pg.wait_for_timeout(80)
    await scroll_hm(pg); await pg.screenshot(path=os.path.join(SHOT, 'hangman-mid.png'), full_page=False)
    mid_staff = await pg.evaluate("[...document.querySelectorAll('#staff .lt')].map(e=>e.textContent).join('')")
    check('desktop mid-game staff mixes letters and blanks', 'T' in mid_staff and '_' in mid_staff, mid_staff)

    # commands
    st = await cmd(pg, 'Status')
    check('desktop Status reply shape', st.startswith('4 lives left.') and 'letters guessed' in st and 'Current:' in st, st)
    lv = await cmd(pg, 'Lives Left')
    check('desktop Lives Left reply', lv == '4 lives left.', lv)
    rpt = await cmd(pg, 'Guess A')
    check('desktop repeat guess', rpt == 'Already guessed A.', rpt)

    # Play also has a button (close hangman, go Play)
    await pg.click('[data-act=hangman-close]')
    await pg.wait_for_timeout(200)
    await pg.click('#tabs [data-go="1"]')
    await pg.wait_for_timeout(200)
    play_btn = await pg.locator('[data-act=hangman]').count()
    as_hm = await pg.locator('[data-act=hangman-current]').count()
    check('desktop Play has Hangman Cipher button', play_btn >= 1, play_btn)
    check('desktop Play as Hangman on current message', as_hm >= 1, as_hm)

    # win path: new game then all unique letters
    win_reply = await cmd(pg, 'New Hangman Game')
    check('desktop New Hangman Game reply', win_reply == 'New Hangman game started. 5 lives.', win_reply)
    await pg.wait_for_selector('.hm-pattern')
    await blur(pg)
    letters = await pg.evaluate("window.__cs.HM.uniqueLetters(window.__cs.S.hangman.secret)")
    for L in letters:
        await pg.click(f'[data-hm={L}]')
        await pg.wait_for_timeout(60)
    await pg.wait_for_selector('.hm-banner.win', timeout=5000)
    end = await last_log(pg)
    banner = await pg.inner_text('.hm-banner')
    check('desktop win reply', end == 'You win! Full message: THE MIDNIGHT TRAIN TO GEORGIA', end)
    check('desktop win banner shows full message', 'You win!' in banner and 'THE MIDNIGHT TRAIN TO GEORGIA' in banner, banner)
    await scroll_hm(pg); await pg.screenshot(path=os.path.join(SHOT, 'hangman-win.png'), full_page=False)
    wcmd = await cmd(pg, 'Win')
    check('desktop Win command after a win', wcmd == 'You win! Full message: THE MIDNIGHT TRAIN TO GEORGIA', wcmd)

    # lose path
    lose_start = await cmd(pg, 'Restart')
    check('desktop Restart alias starts a new game', lose_start == 'New Hangman game started. 5 lives.', lose_start)
    await blur(pg)
    for L in 'BCFJK':
        await pg.click(f'[data-hm={L}]')
        await pg.wait_for_timeout(80)
    lose = await last_log(pg)
    check('desktop lose reply', lose == 'No lives left. Full message: THE MIDNIGHT TRAIN TO GEORGIA', lose)
    await scroll_hm(pg); await pg.screenshot(path=os.path.join(SHOT, 'hangman-lose.png'), full_page=False)
    lcmd = await cmd(pg, 'Lose')
    check('desktop Lose command after a lose', lcmd == 'No lives left. Full message: THE MIDNIGHT TRAIN TO GEORGIA', lcmd)

    give = await cmd(pg, 'Hangman Cipher')
    await cmd(pg, 'Guess Z')
    gu = await cmd(pg, 'Give Up')
    check('desktop Give Up reply', gu == 'You gave up. Full message: THE MIDNIGHT TRAIN TO GEORGIA', gu)

    check('desktop no page errors', not errs, errs[:3])
    vp = pg.viewport_size
    check('desktop viewport is 1366x768', vp == {'width': 1366, 'height': 768}, vp)
    await ctx.close()

async def run_phone(b):
    ctx = await b.new_context(
        viewport={'width': 390, 'height': 800},
        user_agent='Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36',
        is_mobile=True,
        has_touch=True,
    )
    pg = await ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await open_hangman_home(pg)
    check('phone Hangman opens from Home', await pg.locator('.hm-pattern').count() >= 1)
    start = await last_log(pg)
    check('phone start reply exact', 'Hangman mode activated for THE MIDNIGHT TRAIN TO GEORGIA' in start, start)
    keys = await pg.locator('#hm-keys [data-hm]').count()
    check('phone on-screen A-Z keyboard', keys == 26, keys)
    await pg.click('[data-hm=A]')
    await pg.wait_for_timeout(150)
    check('phone tap A is correct', (await last_log(pg)) == 'Correct! A highlighted.')
    await pg.click('[data-hm=Q]')
    await pg.wait_for_timeout(150)
    check('phone wrong Q loses a life', (await last_log(pg)) == 'Wrong! 4 lives left.')
    # Play button still reachable from a fresh load
    await pg.click('[data-act=hangman-close]')
    await pg.click('#tabs [data-go="1"]')
    await pg.wait_for_timeout(200)
    check('phone Play has Hangman Cipher button', await pg.locator('[data-act=hangman]').count() >= 1)
    check('phone no page errors', not errs, errs[:3])
    await ctx.close()

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        await run_desktop(b)
        await run_phone(b)
        await b.close()
    failed = sum(1 for _, ok in res if not ok)
    print('TOTAL', len(res), 'failed', failed, flush=True)
    sys.exit(1 if failed else 0)

if __name__ == '__main__':
    asyncio.run(main())
