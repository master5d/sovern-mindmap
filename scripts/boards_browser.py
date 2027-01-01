"""Production UI checks. All URLs are fulfilled locally, in a disposable profile."""
import argparse
import json
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from browser_engine import launch

DIST = Path(__file__).resolve().parents[1] / "dist"
ORIGIN = "http://localhost:1420/"
SEED = """
if (!localStorage.getItem('sovern-boards')) {
  localStorage.setItem('sovern-boards', JSON.stringify({activeBoardId:'a',
    boards:['a','b'].map(id=>({id,name:'Board '+id,kind:'user'}))}))
  localStorage.setItem('sovern-workspace:a',JSON.stringify({nodes:[],edges:[]}))
}
"""


DELAY_BOARDS = """const original=window.fetch
      window.fetch=(url,...args)=>url==='/api/boards'
        ?new Promise(resolve=>{document.documentElement.dataset.release='ready';window.release=()=>resolve(new Response('[]'))})
        :original(url,...args)"""


def serve(route, delay_boards=False):
    url = urlsplit(route.request.url)
    file = (DIST / (url.path.strip("/") or "index.html")).resolve()
    if url.hostname == "localhost" and file.is_relative_to(DIST) and file.is_file():
        if delay_boards and file.name == "index.html":
            html = file.read_text(encoding="utf-8")
            route.fulfill(content_type="text/html", body=html.replace(
                "<head>", f"<head><script>{DELAY_BOARDS}</script>", 1))
        else:
            route.fulfill(path=file)
    else:
        route.fulfill(status=404, body="")


def check_topics(browser):
    page = browser.new_page(viewport={"width": 1366, "height": 768}, service_workers="block")
    page.set_default_timeout(10000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/*", serve)
    page.add_init_script(SEED)
    page.goto(ORIGIN)
    expect(page.get_by_role("tab", name="Board a")).to_be_visible()
    page.mouse.dblclick(300, 240)
    picker = page.locator("dialog.topic-picker")
    expect(picker).to_be_visible()
    field = picker.get_by_label("Topic", exact=True)
    field.fill("First idea")
    first = picker.locator(".topic-choices [aria-pressed=true]").get_attribute("data-code")
    field.press("Tab")
    other = picker.locator(".topic-choices [aria-pressed=true]").get_attribute("data-code")
    assert first != other
    field.press("Enter")
    badge = page.locator(".topic-badge")
    expect(badge).to_have_attribute("data-code", other)
    badge.click()
    expect(field).to_have_value("First idea")
    field.press("Shift+Tab")
    field.press("Enter")
    expect(badge).to_have_attribute("data-code", first)
    page.get_by_title("New topic", exact=True).click()
    field.fill("Second topic")
    field.press("Enter")
    expect(badge).to_have_count(2)
    page.get_by_title("New synapse").click()
    dialog = page.get_by_role("dialog", name="Synapse")
    dialog.get_by_role("combobox", name="From").select_option(index=1)
    dialog.get_by_role("combobox", name="To", exact=True).select_option(index=2)
    dialog.get_by_label("Relation").fill("supports")
    dialog.get_by_label("Both directions").check()
    dialog.get_by_text("Save link").click()
    expect(page.locator(".react-flow__edge")).to_have_count(1)
    page.get_by_title("Filter topics").click()
    page.get_by_label("Search topics").fill(first+":First")
    expect(badge).to_have_count(1)
    page.get_by_role("button", name="Done", exact=True).click()
    page.reload()
    expect(badge).to_have_count(2)
    expect(page.locator(".react-flow__edge")).to_have_count(1)
    expect(page.get_by_text("supports", exact=True)).to_be_visible()
    assert not errors, errors
    page.close()
    print("Metacode picker, synapse and reload with filtered nodes OK")


def check_board_menu(browser):
    for width in (1366, 768, 390, 320):
        page = browser.new_page(viewport={"width": width, "height": 768}, service_workers="block")
        page.set_default_timeout(9000)
        page.route("**/*", serve)
        page.add_init_script(SEED.replace("['a','b']", "Array.from('abcdefghijklmnopqrst')"))
        page.goto(ORIGIN)
        tabs = page.get_by_role("tablist", name="Boards")
        switch = page.get_by_label("All boards", exact=True)
        expect(switch).to_be_in_viewport(ratio=1)
        expect(page.get_by_title("New board", exact=True)).to_be_in_viewport(ratio=1)
        assert page.locator(".map-head").evaluate("e => e.scrollWidth <= e.clientWidth")
        assert tabs.evaluate("""e => e.scrollWidth > e.clientWidth && e.clientWidth > 90
            && getComputedStyle(e).scrollbarWidth === 'none'""")
        switch.select_option("t")
        last = page.get_by_role("tab", name="Board t")
        expect(last).to_have_attribute("aria-selected", "true")
        expect(last).to_be_in_viewport(ratio=0.99)
        last.press("Home")
        expect(page.get_by_role("tab", name="Board a")).to_be_focused()
        expect(last).to_have_attribute("aria-selected", "true")
        page.close()


def check(browser):
    page = browser.new_page(viewport={"width": 1366, "height": 768}, service_workers="block")
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(9000)
    page.route("**/*", serve)
    page.add_init_script(SEED)
    page.goto(ORIGIN)
    a, b = [page.get_by_role("tab", name="Board " + key) for key in "ab"]
    shape = page.locator('button[aria-label="server"]')
    done = page.get_by_role("button", name="Done", exact=True)
    nodes = page.locator(".react-flow__node")
    expect(a).to_be_visible()
    page.get_by_title("Manual controls").click()
    shape.click()
    done.click()
    expect(done).to_have_count(0)
    assert page.evaluate("localStorage.getItem('sovern-workspace')") is None
    page.reload()
    expect(nodes).to_have_count(1)
    print("Done + reload OK")

    page.add_script_tag(content="""(()=>{
      const write=Storage.prototype.setItem
      window.failKey='sovern-workspace:a'
      Storage.prototype.setItem=function(k,v){
        if(k===window.failKey) throw new DOMException('quota','QuotaExceededError')
        return write.call(this,k,v)
      }
    })()""")
    page.get_by_title("Manual controls").click()
    shape.click()
    alert = page.get_by_role("alert")
    expect(alert).to_contain_text("not saved")
    expect(page.get_by_text("Saved ✓", exact=True)).to_have_count(0)
    with page.expect_download() as download:
        page.get_by_text("Save copy", exact=True).click()
    assert len(json.loads(download.value.path().read_text(encoding="utf-8"))["nodes"]) == 2
    done.click()
    b.click()
    expect(a).to_have_attribute("aria-selected", "true")
    page.add_script_tag(content="window.failKey=null")
    page.get_by_text("Retry", exact=True).click()
    expect(alert).to_have_count(0)
    expect(page.get_by_text('Saved ✓', exact=True)).to_be_visible()
    done.click()
    page.reload()
    expect(nodes).to_have_count(2)
    print("Quota + backup + retry OK")

    page.add_script_tag(content="""(()=>{
      const real=window.fetch
      window.fetch=(url,...args)=>String(url).includes('chat/completions')
        ? new Promise(resolve=>{document.documentElement.dataset.reply='ready';window.reply=()=>resolve(new Response(JSON.stringify({
          choices:[{message:{content:JSON.stringify({nodes:[{id:'x',type:'text',x:0,y:0,
            width:150,height:60,text:'GeneratedOnA',metadata:{'mm:shape':'terminal'}}],edges:[]})}}]
        })))}) : real(url,...args)
    })()""")
    prompt = page.locator('input[placeholder^="Describe"]')
    page.get_by_title("Manual controls").click()
    page.get_by_title("Generate diagram").click()
    prompt.fill("test")
    prompt.press("Enter")
    expect(page.locator("html")).to_have_attribute("data-reply", "ready")
    a.press("ArrowRight")
    expect(b).to_be_focused()
    b.press("Enter")
    expect(b).to_have_attribute("aria-selected", "true")
    page.add_script_tag(content="window.reply()")
    expect(page.get_by_text("No diagram was added.", exact=False)).to_be_visible()
    expect(nodes).to_have_count(0)
    expect(prompt).to_have_value("test")
    a.press("Space")
    expect(nodes).to_have_count(2)
    print("Keyboard + delayed generation OK")

    page.route(ORIGIN, lambda route: serve(route, delay_boards=True))
    page.reload(wait_until="domcontentloaded")
    expect(page.locator("html")).to_have_attribute("data-release", "ready")
    expect(a).to_be_visible(timeout=2000)
    expect(nodes).to_have_count(2)
    page.add_script_tag(content="window.release()")
    page.evaluate('''localStorage.setItem('sovern-workspace',JSON.stringify({
        nodes:[{id:'legacy',type:'text',x:0,y:0,width:130,height:70,text:'Recovery'}],edges:[]}))''')
    page.get_by_title("Manual controls").click()
    page.get_by_title("Open legacy workspace as a new board").click()
    expect(page.get_by_role("tab", name="Recovered workspace")).to_have_attribute("aria-selected", "true")
    expect(nodes).to_have_count(1)
    expect(page.get_by_text("Saved ✓", exact=True)).to_be_visible()
    a.click()
    expect(nodes).to_have_count(2)
    print("Legacy recovery into separate board OK")
    assert not errors, errors
    print("Local startup before API response OK")
    page.close()


def measure(browser, repeat):
    """Navigation to two animation frames after graph mount. Advisory, no network."""
    for count in (100, 500):
        samples = []
        for _ in range(repeat):
            page = browser.new_page(viewport={"width": 1366, "height": 768}, service_workers="block")
            page.set_default_timeout(15000)
            page.route("**/*", serve)
            page.add_init_script(SEED + """
            const nodes=Array.from({length:COUNT},(_,i)=>({
              id:String(i),type:'text',text:'N'+i,x:i%20*200,y:Math.floor(i/20)*120,width:150,height:65}))
            const edges=nodes.slice(1).map((n,i)=>({
              id:'e'+i,fromNode:String(Math.floor(i/2)),toNode:n.id}))
            localStorage.setItem('sovern-workspace:a',JSON.stringify({nodes,edges}))
            """.replace('COUNT', str(count)))
            page.goto(ORIGIN, wait_until="domcontentloaded")
            page.wait_for_function("""n=>document.querySelectorAll('.react-flow__node').length===n
                && document.querySelectorAll('.react-flow__edge').length===n-1""", arg=count)
            elapsed = page.evaluate("""()=>new Promise(resolve=>requestAnimationFrame(
              ()=>requestAnimationFrame(()=>resolve(Math.round(performance.now())))))""")
            samples.append(elapsed)
            page.close()
        print(json.dumps(dict(nodes=count, edges=count-1, mount_ms=samples)))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--channel", help="Playwright Chromium channel (e.g. chrome) or camoufox")
    parser.add_argument("--measure", type=int, default=0, help="Repeat advisory graph mount measurements")
    args = parser.parse_args()
    with sync_playwright() as playwright:
        with launch(playwright, args.channel) as browser:
            check(browser)
            check_topics(browser)
            check_board_menu(browser)
            if args.measure > 0:
                measure(browser, args.measure)
