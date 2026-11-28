"""Spotify page test. Spotify's script is replaced by a stand-in, so this needs no network
and does not show how the real player behaves. Set CHROME_PATH to use an installed Chrome."""
import json
import os
import pathlib

from playwright.sync_api import sync_playwright

APP = (pathlib.Path(__file__).resolve().parent.parent / "web" / "index.html").as_uri()
API = "https://open.spotify.com/embed/iframe-api/v1"
EP = "A" * 22  # made-up ID in the right shape
STAND_IN = """
window.__calls = [];
window.__listeners = {};
const record = name => (...args) => window.__calls.push([name, ...args]);
window.onSpotifyIframeApiReady({ createController(slot, options, ready) {
  window.__options = options;
  const box = document.createElement('div');
  box.textContent = "Test stand-in. Spotify's player appears here.";
  box.style.cssText = 'height:232px;display:grid;place-items:center;border:2px dashed gray;border-radius:12px';
  slot.replaceWith(box);
  ready({ addListener: (n, f) => { window.__listeners[n] = f; }, destroy: () => box.remove(),
    play: record('play'), pause: record('pause'), resume: record('resume'), togglePlay: record('togglePlay'),
    restart: record('restart'), seek: record('seek'), loadUri: record('loadUri'), loadEntity: record('loadEntity') });
}});
window.__emit = (s, d) => window.__listeners.playback_update({ data: { position: s * 1000, duration: d * 1000, isPaused: false } });
"""

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get("CHROME_PATH"))
    page = browser.new_page(viewport={"width": 1200, "height": 900})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    requested = []
    page.on("request", lambda r: requested.append(r.url))
    page.route(API, lambda route: route.fulfill(content_type="application/javascript", body=STAND_IN))
    page.goto(APP)
    assert not any("spotify.com" in u for u in requested), "No Spotify contact before a link is opened"

    def command(text):
        page.fill("#cmd", text)
        page.press("#cmd", "Enter")
        return page.inner_text("#card")

    def open_link(link):
        page.fill("#spotifyLink", link)
        page.press("#spotifyLink", "Enter")
        return page.inner_text("#linkError") if page.is_visible("#linkError") else ""

    count = lambda: page.inner_text("#count")

    for bad, expected in [
        ("not a link", "full Spotify episode link"),
        (f"https://open.spotify.com/show/{EP}", "whole show"),
        (f"https://open.spotify.com/track/{EP}", "episodes only"),
        (f"https://open.spotify.com.example.com/episode/{EP}", "isn't an open.spotify.com"),
        (f"http://open.spotify.com/episode/{EP}", "isn't an open.spotify.com"),
        ("https://spotify.link/abc", "Short spotify.link"),
        ("https://open.spotify.com/episode/tooshort", "episodes only"),
    ]:
        assert expected in open_link(bad), bad
        assert page.inner_text("#epTitle") == "The first week problem"

    assert open_link(f"https://open.spotify.com/intl-fr/episode/{EP}?si=abc123") == ""
    page.wait_for_function("!!window.__listeners?.playback_update")
    assert page.evaluate("window.__options.uri") == f"spotify:episode:{EP}"
    assert page.url.endswith("#spotify=" + EP)
    assert count() == "0 moments"
    assert not page.is_visible("#play") and not page.is_visible("#transcript")

    # Position unknown: nothing is guessed.
    assert "can't see where you are" in command("save that")
    assert "wasn't saved" in command("note that this matters")
    assert count() == "0 moments"

    page.evaluate("__emit(754, 3600)")
    assert "12:34" in page.inner_text("#posStatus")
    calls = lambda: page.evaluate("window.__calls")

    # The voice key saves the last 30 seconds and pauses Spotify so you can comment.
    result = command("save that")
    assert "Saved 12:04 to 12:34" in result and "Paused" in result
    assert calls() == [["pause"]]
    assert "Note added" in command("note that this matters")
    assert calls() == [["pause"]]

    # Voice controls the Spotify player too (demo choice; see docs/spotify.md).
    assert "Moved back to 12:04" in command("go back 30 seconds")
    assert "Playing" in command("play")
    assert "Paused" in command("pause")
    assert calls()[1:] == [["seek", 724], ["resume"], ["pause"]]
    page.evaluate("window.__calls = []")
    page.evaluate("Marker.add_note({text:'x'}); Marker.list_moments()")
    assert calls() == []

    page.get_by_role("button", name="Jump to start").first.click()
    assert calls() == [["resume"], ["seek", 724]]

    page.fill("#atTime", "banana")
    page.press("#atTime", "Enter")
    assert "minutes and seconds" in page.inner_text("#card")
    page.fill("#atTime", "1:02:03")
    page.press("#atTime", "Enter")
    assert "Saved 1:01:33 to 1:02:03" in page.inner_text("#card")

    page.fill("#epLabel", "My test episode")
    page.click("#exportBtn")
    notes = page.input_value("#exportText")
    assert notes.startswith("# My test episode") and f"https://open.spotify.com/episode/{EP}" in notes
    assert "this matters" in notes and "Show:" not in notes and not page.is_visible("#withExcerpts")
    saved = json.loads(page.evaluate(f"localStorage.getItem('marker:spotify:{EP}')"))
    assert set(saved) == {"moments", "nextId", "link", "label"}
    page.click("#closeExport")

    page.reload()
    page.wait_for_function("!!window.__listeners?.playback_update")
    assert page.inner_text("#epTitle") == "My test episode" and page.locator(".moment").count() == 2

    page.click("#backBtn")
    page.click("#sampleBtn")
    assert page.inner_text("#epTitle") == "The first week problem" and "#spotify" not in page.url
    assert "Moved back to 2:40" in command("go back 30 seconds")
    assert page.is_visible("#play") and page.is_visible("#transcript") and not page.is_visible("#spotifyBox")

    # If Spotify's script can't load, the plain official player still appears.
    other = browser.new_page()
    other.on("pageerror", lambda e: errors.append(str(e)))
    other.route("https://open.spotify.com/**", lambda route: route.abort())
    other.goto(APP + "#spotify=" + EP)
    other.wait_for_selector("#spotifyHost iframe")
    assert other.get_attribute("#spotifyHost iframe", "src") == f"https://open.spotify.com/embed/episode/{EP}"
    assert "can't read the position" in other.inner_text("#posStatus")
    other.fill("#atTime", "5:00")
    other.press("#atTime", "Enter")
    assert "Saved 4:30 to 5:00" in other.inner_text("#card")

    assert not errors, errors
    browser.close()

print("Spotify page test passed")
