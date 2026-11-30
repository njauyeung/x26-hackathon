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
    page.evaluate("openSample()")

    def command(text):
        page.evaluate("t => send(t)", text)   # same path as speaking
        return page.inner_text("#card")

    count = lambda: page.locator("#moments .moment").count()

    assert count() == 1
    assert "Saved 2:40 to 3:10" in command("save that")
    assert "Note added" in command("note that this is useful")
    assert "Moved back to 2:40" in command("go back 30 seconds")
    assert "2 saved" in command("what have I saved?")
    assert "Note created at 2:40" in command("a typed note")  # anything else said becomes a note
    assert count() == 3

    assert page.locator(".moment .stamp").first.inner_text() == "1:14"  # bookmarks listed in time order
    assert "Moved back to 2:10" in command("rewind 30 seconds")
    assert "Skipped ahead to 2:55" in command("skip 45 seconds")
    assert "Moved back to 1:55" in command("go back a minute")
    assert "Paused" in command("pause") and "Playing" in command("go")
    command("pause")
    page.locator(".moment").first.get_by_role("button", name="Delete").click()
    assert count() == 2
    page.locator("#card button").click()
    assert count() == 3

    notes = page.evaluate("notesMarkdown(gatherNotes().find(g => g.id === 'sample'))")
    assert "This is useful" in notes

    page.reload()
    assert count() == 3
    assert not errors, errors
    browser.close()

print("Smoke test passed")
