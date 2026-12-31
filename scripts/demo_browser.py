from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect
from browser_engine import launch
import argparse

parser = argparse.ArgumentParser(description="Smoke-test the local Pages build or deployed demo")
parser.add_argument("--live", action="store_true")
parser.add_argument("--channel", help="Playwright Chromium channel (e.g. chrome) or camoufox")
parser.add_argument("--dist", type=Path, default=Path("dist"))
args = parser.parse_args()
url='https://master5d.github.io/sovern-mindmap/'
with sync_playwright() as w:
    b=launch(w, args.channel)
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
        path=args.dist/(urlsplit(u).path[len('/sovern-mindmap/'):] or 'index.html')
        assert path.resolve().is_relative_to(args.dist.resolve())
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
        expect(p.locator('.lab-stage canvas.carpet-art')).to_be_visible()
        p.get_by_title('Живой ковёр').click()
        expect(p.locator('.pillar-tabs svg polygon')).to_have_count(3)
        expect(p.locator('.pillar-tabs')).to_contain_text('Draft')
        if not args.live:
            expect(p.locator('.lab-signals [data-agent-count]')).to_have_count(1)
            expect(p.locator('.lab-signals [data-binding]')).to_have_count(1)
            expect(p.locator('.lab-signals [data-switch]')).to_have_count(1)
            expect(p.locator('.lab-signals .recent-git')).to_have_count(2)
            # Browser profile is isolated. Simulate an inactive project with a
            # reserved position and verify that a reload never auto-compacts.
            key = 'mindmapping.lab.demo.slots.1.carpet'
            p.wait_for_function("key => !!localStorage.getItem(key)", arg=key)
            original = p.evaluate("key => JSON.parse(localStorage.getItem(key))", key)
            assert len(original['seats']) == 45
            p.evaluate('''key => {
              const plan = JSON.parse(localStorage.getItem(key))
              plan.seats['project:former'] = {layer:2,x:302,y:0}
              localStorage.setItem(key,JSON.stringify(plan))
            }''',key)
            p.reload()
            p.get_by_title('Живой ковёр').click()
            p.get_by_title('Источники и управление').click()
            expect(p.locator('[data-carpet-revision]')).to_contain_text('удаления — 1')
            restored = p.evaluate("key => JSON.parse(localStorage.getItem(key))", key)
            assert restored['seats'].pop('project:former')['x'] == 302 and restored == original
            p.get_by_title('Источники и управление').click()
            print('Carpet positions and absent IDs survive reload OK')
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
            if not args.live and project == "Library":
                p.locator('.lab-stage aside [data-depth="code"]').click()
                source = p.locator('.lab-stage aside [data-source-preview]')
                expect(source).to_contain_text('Демо')
                expect(source.locator('pre')).to_have_attribute('aria-label', 'repo/main.ts')
                expect(source.locator('[aria-current="location"]')).to_contain_text('import')
                print('Library code preview with highlighted import OK')
            p.get_by_title("Вся лаба", exact=True).click()
        print('Two projects, same filename, both projections OK')
        if not args.live:
            p.get_by_label("Найти узел", exact=True).fill("Library")
            p.locator(".lab-stage aside button").filter(has_text="Library").first.click()
            p.get_by_title('Проекции знаний', exact=True).click()
            knowledge = p.locator('.lab-stage aside .lab-knowledge')
            knowledge.locator('[data-lens="decisions"]').click()
            axis = knowledge.get_by_label('Метакоды', exact=True)
            axis.select_option('role')
            knowledge.locator('[data-metacode="decision"]').click()
            expect(p.locator('[data-semantic-ring="project:library"]')).to_have_count(1)
            expect(knowledge.locator('[data-record="demo-decision"] [data-project-mark]')).to_have_attribute('data-project-mark', 'project:library')
            knowledge.locator('[data-record="demo-decision"]').click()
            evidence = knowledge.locator('[data-evidence="demo-decision"]')
            expect(evidence).to_contain_text('Library/main.ts:1')
            expect(evidence.locator('[data-tag="documented"]')).to_be_visible()
            expect(evidence.locator('[data-tag="cites"]')).to_be_visible()
            axis.select_option('off')
            expect(p.locator('[data-semantic-ring]')).to_have_count(0)
            knowledge.locator('[data-record="demo-decision"]').click()
            expect(evidence.get_by_role('button').first).to_be_enabled()
            p.locator('.lab-stage aside .lab-x').click()
            expect(knowledge).to_be_hidden()
            p.get_by_title("Вся лаба", exact=True).click()
            print('Library decision and file evidence OK')
        p.get_by_label("Найти узел", exact=True).fill("Library")
        p.locator(".lab-stage aside button").filter(has_text="Library").first.click()
        if not args.live:
            p.get_by_title('История лабы').click()
            commits = p.get_by_label('Коммит проекта', exact=True)
            expect(commits).to_have_value('3')
            commits.press('Home')
            expect(commits).to_have_value('1')
            commits.press('End')
            expect(commits).to_have_value('3')
            click('Сейчас ↗')
            print('Git scrubber, documented binding, presence and switch OK')
        p.get_by_role("button", name="Dependencies", exact=True).click()
        woven = p.locator('.route-row [data-route-mark="project:library→project:atlas"]')
        expect(woven).to_be_visible()
        expect(woven.locator("polygon")).to_have_count(2)
        if not args.live:
            woven.locator('xpath=ancestor::button').click()
            p.locator('.route-row .lab-source').first.click()
            expect(p.locator('.lab-evidence')).to_contain_text('Строка 1 в снимке')
            expect(p.locator('.lab-stage aside h3')).to_contain_text('main.ts')
            expect(p.locator('.lab-stage aside h3 [data-project-mark]')).to_have_attribute('data-project-mark','project:library')
        p.get_by_title("Вся лаба", exact=True).click()
        print('Combined project route OK')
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
        touch_sizes = [(390, 844), (844, 390), (768, 1024)]
        if b.browser_type.name != "chromium":
            print("Touch skipped: Firefox does not support Playwright is_mobile emulation", flush=True)
            touch_sizes = []
        for width, height in touch_sizes:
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
        # Exercise scoring only. Automated timings are not usability measurements.
        if not args.live:
            p.goto(url + '?view=lab&study=marks')
            seen = {True: [], False: []}
            for i in range(8):
                target = p.locator('.study-target strong').inner_text()
                marked = bool(p.locator('.study-target svg').count())
                seen[marked].append(target)
                p.locator('.study-next').click()
                choices = p.locator('.study-grid button')
                expect(choices).to_have_count(4)
                expect(p.locator('.study-grid svg')).to_have_count(4 if marked else 0)
                if marked and len(seen[True]) == 1:
                    choices.filter(has_not_text=target).first.click()
                    expect(p.locator('.study-grid button:disabled')).to_have_count(1)
                choices.filter(has_text=target).click()
            assert len(set(seen[True])) == 4 and sorted(seen[True]) == sorted(seen[False])
            rows = p.locator('.return-study tbody tr')
            expect(rows.first).to_contain_text('1 / 4')
            expect(rows.last).to_contain_text('0 / 4')
            click('К карте ↗')
            p.locator('.lab-stage canvas[tabindex]').wait_for()
            assert 'study=' not in p.url
            print('Return study: 8 trials, one deliberate error, scoring and exit OK')
        assert not errors
    finally:
        print('errors',errors[:5])
        b.close()
