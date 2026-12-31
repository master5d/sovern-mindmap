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
        p.get_by_title("Manual controls").click()
        p.locator('button[aria-label="server"]').click()
        click('Done')
        expect(nodes).to_have_count(8)
        p.reload()
        expect(nodes).to_have_count(8)
        print('Editor 7 -> 8 persisted')
        assert p.goto(url+"?view=lab").status==200
        p.locator('.lab-stage canvas[tabindex]').wait_for()
        p.get_by_title('Живой ковёр').click()
        for project in ("Library", "Planner"):
            p.get_by_label("Найти узел", exact=True).fill(project)
            p.locator(".lab-stage aside button").filter(has_text=project).first.click()
            p.locator("button.lab-reveal").click()
            p.locator(".lab-stage aside button").filter(has_text="main.ts").first.click()
            symbol = p.locator(".lab-stage aside h3 [data-project-mark]")
            expect(symbol).to_have_attribute("data-project-mark", "project:" + project.lower())
            p.get_by_title("Живой ковёр").click()
            expect(symbol).to_have_attribute("data-project-mark", "project:" + project.lower())
            expect(p.locator(".lab-stage aside h3")).to_have_text("main.ts")
            p.get_by_title("Вся лаба", exact=True).click()
        print('Two projects, same filename, both projections OK')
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
        for width, height in [(390, 844), (844, 390), (768, 1024)]:
            phone = b.new_page(viewport={"width": width, "height": height},
                               has_touch=True, is_mobile=True, reduced_motion="reduce",
                               service_workers="block")
            phone.set_default_timeout(8500)
            phone.on("pageerror", lambda e: errors.append(str(e)[:100]))
            phone.route("**/*", serve)
            assert phone.goto(url).status == 200
            cards = phone.locator(".react-flow__node")
            expect(cards).to_have_count(7)
            expand = phone.get_by_label("Expand shape library")
            expect(expand).to_be_visible()
            assert phone.evaluate("document.body.scrollWidth <= innerWidth")
            new_board = phone.get_by_title("New board", exact=True)
            expect(new_board).to_be_in_viewport(ratio=1)
            new_board.tap(trial=True)
            expand.tap()
            phone.get_by_role("button", name="server", exact=True).tap()
            title = phone.get_by_role("textbox", name="Title", exact=True)
            title.tap()
            title.fill("Mobile server")
            phone.get_by_role("button", name="Done", exact=True).tap()
            expect(title).to_have_count(0)
            phone.reload()
            expect(cards).to_have_count(8)
            expect(cards.filter(has_text="Mobile server")).to_have_count(1)
            assert phone.goto(url + "?view=lab").status == 200
            carpet = phone.get_by_title("Живой ковёр")
            carpet.tap()
            expect(carpet).to_have_attribute("aria-pressed", "true")
            phone.get_by_title("Увеличить", exact=True).tap()
            phone.get_by_title("Вся лаба", exact=True).tap()
            assert phone.evaluate("document.body.scrollWidth <= innerWidth")
            print(f"Touch {width}x{height}: save, reload, carpet, zoom and fit OK", flush=True)
            phone.close()
        assert not errors
    finally:
        print('errors',errors[:5])
        b.close()
