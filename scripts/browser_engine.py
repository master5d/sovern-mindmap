"""Launch disposable browsers for the local UI checks. CI uses bundled Chromium."""
from playwright.sync_api import Browser, Playwright


def launch(playwright: Playwright, channel: str | None = None) -> Browser:
    if channel == "camoufox":
        # Optional local dependency. Chromium CI must not require this package.
        from camoufox.sync_api import NewBrowser

        browser = NewBrowser(playwright, headless=True, timeout=60000)
        print(f"Camoufox (Firefox {browser.version})", flush=True)
        return browser

    browser = playwright.chromium.launch(channel=channel, headless=True, timeout=60000)
    if channel == "chrome":
        # Playwright selects the installed Chrome channel. Confirm the running
        # browser over CDP rather than trusting the page's user agent.
        try:
            session = browser.new_browser_cdp_session()
            try:
                product = session.send("Browser.getVersion")["product"]
            finally:
                session.detach()
            if product != f"Chrome/{browser.version}":
                raise RuntimeError(f"Unexpected Chrome CDP product: {product}")
            print(f"Chrome channel confirmed by CDP: {product}", flush=True)
        except Exception:
            browser.close()
            raise
    else:
        print(f"{channel or 'Chromium'} {browser.version}", flush=True)
    return browser
