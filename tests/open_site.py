"""Open MRKR as if from the public site (an https origin) and keep it open until stdin closes.
The site's files are served by a stand-in; the page must reach the local bridge on 127.0.0.1:4317."""
import os
import pathlib
import select
import sys
import urllib.parse

from playwright.sync_api import sync_playwright

WEB = pathlib.Path(__file__).resolve().parent.parent / "web"
ORIGIN = sys.argv[1]

def files(route):
    path = urllib.parse.urlparse(route.request.url).path.lstrip("/") or "index.html"
    f = WEB / path
    kinds = {".html": "text/html", ".js": "text/javascript", ".css": "text/css"}
    route.fulfill(status=200 if f.is_file() else 404, content_type=kinds.get(f.suffix, "text/plain"), body=f.read_text() if f.is_file() else "")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get("CHROME_PATH"))
    context = browser.new_context()
    # Real Chrome asks the person once to let the site reach apps on this computer; grant it here.
    for name in ("local-network-access", "loopback-network", "local-network"):
        try:
            context.grant_permissions([name], origin=ORIGIN)
        except Exception:
            pass
    page = context.new_page()
    page.route(ORIGIN + "/**", files)
    page.goto(ORIGIN + "/")
    page.click("#sampleBtn")
    page.wait_for_function("document.getElementById('vosStatus').textContent === 'VoiceOS connected'", timeout=15000)
    print("ready", flush=True)
    while not select.select([sys.stdin], [], [], 0)[0]:
        page.wait_for_timeout(100)
    browser.close()
