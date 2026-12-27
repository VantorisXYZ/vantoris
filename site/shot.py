from playwright.sync_api import sync_playwright
import sys
with sync_playwright() as p:
    b=p.chromium.launch()
    for name,w,h in [('index',1366,900),('tokenomics',1366,900),('whitepaper',1366,900),('technical-overview',1366,900),('index',390,844),('tokenomics',390,844),('whitepaper',390,844)]:
        pg=b.new_page(viewport={'width':w,'height':h})
        errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        pg.goto(f'file:///workspace/work/vantoris/new/{name}.html'); pg.wait_for_timeout(300)
        pg.evaluate("document.querySelectorAll('.rv').forEach(e=>{e.style.transition='none';e.classList.add('in')})")
        pg.screenshot(path=f'/workspace/work/vantoris/shots/{name}-{w}.png',full_page=True)
        print(name,w,errs, pg.evaluate("document.documentElement.scrollWidth"))
    b.close()
