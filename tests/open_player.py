"""Open the player and keep it open until stdin closes."""
import os
import sys

from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get("CHROME_PATH"))
    page = browser.new_page()
    page.goto(sys.argv[1])
    page.wait_for_function("document.getElementById('bridge').textContent === 'Voice bridge ready.'")
    page.click("#sampleBtn")
    print("ready", flush=True)
    # Pump browser events while waiting for the parent to close stdin.
    import select
    while not select.select([sys.stdin], [], [], 0)[0]:
        page.wait_for_timeout(100)
    browser.close()
