"""Smoke test for web/index.html. Set CHROME_PATH to use an installed Chrome."""
import os
import pathlib

from playwright.sync_api import sync_playwright

APP = (pathlib.Path(__file__).resolve().parent.parent / "web" / "index.html").as_uri()

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get("CHROME_PATH"))
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(APP)
    assert page.is_visible("#searchInput")  # opens on the podcast browser
    page.click("#sampleBtn")

    def command(text):
        page.fill("#cmd", text)
        page.press("#cmd", "Enter")
        return page.inner_text("#card")

    count = lambda: page.inner_text("#count")

    assert count() == "1 moment"
    assert "Saved 2:40 to 3:10" in command("save that")
    assert "Note added" in command("note that this is useful")
    assert "Next step added" in command("next step: try it")
    assert "Moved back to 2:40" in command("go back 30 seconds")
    assert "2 saved" in command("what have I saved?")
    assert "Saved 2:10 to 2:40" in command("a typed note")  # free text becomes a note
    assert count() == "3 moments"

    first = page.locator(".moment").first
    first.get_by_role("button", name="Move earlier: start").click()
    assert page.locator(".moment .stamp").first.inner_text() == "1:09 to 2:01"
    page.locator(".moment").first.get_by_role("button", name="Delete").click()
    assert count() == "2 moments"
    page.locator("#card button").click()
    assert count() == "3 moments"

    page.click("#exportBtn")
    assert "this is useful" in page.input_value("#exportText")

    page.reload()
    assert count() == "3 moments"
    assert not errors, errors
    browser.close()

print("Smoke test passed")
