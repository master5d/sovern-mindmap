from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect
import argparse

parser = argparse.ArgumentParser(description="Smoke-test the local Pages build or deployed demo")
parser.add_argument("--live", action="store_true")
parser.add_argument("--channel", default=None)
args = parser.parse_args()
url='https://master5d.github.io/sovern-mindmap/'
with sync_playwright() as w:
    b=w.chromium.launch(channel=args.channel,headless=True)
    p=b.new_page(viewport={"width":1440,"height":900},reduced_motion='reduce',service_workers='block')
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)[:100]))
    p.on('response',lambda r:errors.append((r.status,r.url)) if r.status>=400 else None)
    p.set_default_timeout(11000)
    def serve(route):
        u=route.request.url
        if not u.startswith(url) or route.request.method!='GET':
            errors.append(urlsplit(u).path)
            return route.abort()
        if args.live:return route.continue_()
        path=Path('dist')/(urlsplit(u).path[len('/sovern-mindmap/'):] or 'index.html')
        assert path.resolve().is_relative_to(Path('dist').resolve())
        route.fulfill(path=path)
    p.route("**/*",serve)
    def click(name):p.get_by_role('button',name=name,exact=True).click()
    try:
        assert p.goto(url).status==200
        nodes=p.locator('.react-flow__node')
        expect(nodes).to_have_count(7)
        p.locator('button[aria-label="server"]').click()
        click('Done')
        expect(nodes).to_have_count(8)
        p.reload()
        expect(nodes).to_have_count(8)
        print('Editor 7 -> 8 persisted')
        assert p.goto(url+"?view=lab").status==200
        p.locator('.lab-stage canvas[tabindex]').wait_for()
        p.get_by_title('Живой ковёр').click()
        click('Network Lens')
        click('Fabric')
        click('What If')
        p.locator('.net-panel').get_by_text('Без Edge',exact=False).first.click()
        click('По времени')
        p.locator('.loss-count').wait_for()
        losses=p.locator('.loss-map [data-loss]')
        expect(losses).to_have_count(3)
        p.locator('[data-revision="sample-4"]').click()
        expect(losses).to_have_count(2)
        print('Lab OK 3 -> 2')
        assert not errors
    finally:
        print('errors',errors[:5])
        b.close()
