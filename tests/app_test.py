"""Tests the three sections: Podcasts (Apple directory), Notes and Record.
Apple's directory, the microphone and speech recognition are stand-ins, so this needs no
network and doesn't show how the real services behave. Set CHROME_PATH to use an installed Chrome."""
import base64
import io
import json
import os
import pathlib
import urllib.parse
import wave

from playwright.sync_api import sync_playwright

APP = (pathlib.Path(__file__).resolve().parent.parent / "web" / "index.html").as_uri()
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")
ART = "https://is1-ssl.mzstatic.com/test/art.png"
AUDIO = "https://media.example.com/ep1.wav"

buf = io.BytesIO()
with wave.open(buf, "wb") as w:  # 60 seconds of silence
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(8000); w.writeframes(b"\0\0" * 8000 * 60)
WAV = buf.getvalue()

FEED = "https://feeds.example.com/show.xml"
VTT_URL = "https://feeds.example.com/ep1.vtt"
SHOW = {"wrapperType": "track", "kind": "podcast", "collectionId": 111, "collectionName": "Test Show", "feedUrl": FEED,
        "artistName": "Test Host", "primaryGenreName": "Business", "artworkUrl600": ART,
        "collectionViewUrl": "https://podcasts.apple.com/podcast/id111"}
EPISODES = [
    {"wrapperType": "podcastEpisode", "kind": "podcast-episode", "trackId": 1, "trackName": "Ep One",
     "episodeUrl": AUDIO, "episodeGuid": "guid-1", "trackTimeMillis": 60000, "releaseDate": "2026-11-01T10:00:00Z",
     "description": "First test episode.", "artworkUrl600": ART, "trackViewUrl": "https://podcasts.apple.com/ep1"},
    {"wrapperType": "podcastEpisode", "kind": "podcast-episode", "trackId": 2, "trackName": "Ep Two",
     "trackTimeMillis": 120000, "description": "No audio file listed."},
]
RSS = f"""<?xml version="1.0"?><rss version="2.0" xmlns:podcast="https://podcastindex.org/namespace/1.0"><channel><title>Test Show</title>
<item><title>Ep Two</title><guid>guid-2</guid></item>
<item><title>Ep One</title><guid>guid-1</guid><enclosure url="{AUDIO}?tracking=1" type="audio/wav"/>
<podcast:transcript url="https://feeds.example.com/ep1.html" type="text/html"/><podcast:transcript url="{VTT_URL}" type="text/vtt"/></item>
</channel></rss>"""
VTT = """WEBVTT

00:00:00.000 --> 00:00:20.000
Welcome to the test show.

00:00:20.000 --> 00:00:45.000
The stuck list is the idea worth keeping.

00:00:45.000 --> 00:01:00.000
Thanks for listening.
"""
CORS = {"Access-Control-Allow-Origin": "*"}
FAKE_SPEECH = """
window.__srs = [];
class FakeSR {
  constructor(){ window.__srs.push(this); }
  start(){ this.running = true; }
  stop(){ this.running = false; setTimeout(() => this.onend && this.onend(), 0); }
  emit(text){ const r = [{transcript: text}]; r.isFinal = true; this.onresult({resultIndex: 0, results: [r]}); }
}
window.SpeechRecognition = FakeSR; window.webkitSpeechRecognition = FakeSR;
window.__say = text => window.__srs.filter(s => s.running).at(-1).emit(text);
"""

def apple(route):
    url = urllib.parse.urlparse(route.request.url)
    q = urllib.parse.parse_qs(url.query)
    results = [SHOW, {**SHOW, "collectionId": 222, "collectionName": "Other Show", "artworkUrl600": None}] if url.path == "/search" else [SHOW, *EPISODES]
    assert q["media"] == ["podcast"]
    route.fulfill(content_type="text/javascript", body=f"{q['callback'][0]}({json.dumps({'results': results})})")

def serve_audio(route):
    """Answer range requests like a real podcast host, so the player can seek."""
    rng = route.request.headers.get("range", "bytes=0-")
    start, _, end = rng.removeprefix("bytes=").partition("-")
    start, end = int(start), int(end) if end else len(WAV) - 1
    route.fulfill(status=206, body=WAV[start:end + 1], headers={"Content-Type": "audio/wav", "Accept-Ranges": "bytes",
        "Content-Range": f"bytes {start}-{end}/{len(WAV)}", "Content-Length": str(end - start + 1)})

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get("CHROME_PATH"),
        args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"])
    page = browser.new_page(viewport={"width": 1200, "height": 900})
    page.add_init_script(FAKE_SPEECH)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("https://itunes.apple.com/**", apple)
    page.route(ART, lambda r: r.fulfill(content_type="image/png", body=PNG))
    page.route(AUDIO, serve_audio)
    page.route(FEED, lambda r: r.fulfill(content_type="application/rss+xml", body=RSS, headers=CORS))
    page.route(VTT_URL, lambda r: r.fulfill(content_type="text/vtt", body=VTT, headers=CORS))
    page.goto(APP)

    def nav(name):
        page.click(f"a[data-view={name}]")
        page.wait_for_selector(f"#view-{name}", state="visible")

    def command(text):
        page.fill("#cmd", text)
        page.press("#cmd", "Enter")
        page.wait_for_timeout(50)
        return page.inner_text("#card")

    # Nothing is open yet, so voice commands say so.
    assert "Open an episode first" in command("save that")

    # 1. Podcasts: search, cards with art, show, episodes, player.
    page.fill("#searchInput", "design")
    page.press("#searchInput", "Enter")
    page.wait_for_selector("#shows .card")
    assert page.locator("#shows .card").count() == 2
    assert page.locator("#shows img").count() == 1 and page.locator("#shows .art-ph").count() == 1
    assert "2 shows" in page.inner_text("#searchStatus")
    page.locator("#shows .card").first.click()
    page.wait_for_selector(".ep-row")
    assert page.inner_text("#showTitle") == "Test Show"
    assert page.get_attribute("#showLink", "href") == SHOW["collectionViewUrl"]
    assert page.locator(".ep-row").count() == 2
    assert page.get_by_role("button", name="Open Ep Two").is_disabled()
    page.get_by_role("button", name="Open Ep One").click()
    assert page.inner_text("#epTag") == "Apple Podcasts" and page.is_visible("#epLink")
    page.wait_for_function("document.getElementById('dur').textContent === '1:00'")
    assert "First test episode" in page.text_content("#epDesc")
    page.wait_for_selector("#transcript .line")
    assert page.locator("#transcript .line").count() == 3
    assert "publisher's feed" in page.inner_text("#txStatus")
    page.click("#play")
    page.wait_for_function("!audio.paused")
    page.evaluate("audio.currentTime = 50")
    page.wait_for_function("pos >= 50")
    page.evaluate("setPos(50)")
    assert "Saved 0:20 to 0:50" in command("save that")
    assert page.evaluate("audio.paused && !playing")
    assert "stuck list" in page.inner_text(".moment blockquote")
    assert "Note added" in command("note that apple note")
    assert "Moved back to 0:20" in command("go back 30 seconds")
    page.click("#backBtn")
    assert page.is_visible("#showView")
    page.click("#showBackBtn")
    assert page.is_visible("#shows .card")  # search results stay until you go back to the library
    page.click("#clearSearch")
    assert page.is_visible("#recent .card") and "Ep One" in page.inner_text("#recent")

    # 2. Notes: grouped list, quick note, search, export.
    nav("notes")
    assert page.is_visible("#view-notes") and not page.is_visible("#view-podcasts")
    assert "Ep One" in page.inner_text("#allNotes") and "apple note" in page.inner_text("#allNotes")
    assert "Ep One" in page.inner_text("#quickTarget")
    page.click("#quickForm button.primary")
    assert "Write or dictate" in page.inner_text("#quickMsg")
    page.fill("#quickNote", "quick idea")
    page.click("#quickForm button.primary")
    assert "Saved" in page.inner_text("#quickMsg") and "quick idea" in page.inner_text("#allNotes")
    page.fill("#noteSearch", "zzz")
    assert "No notes match" in page.inner_text("#allNotes")
    page.fill("#noteSearch", "quick")
    assert page.locator(".note-row").count() == 1
    page.click("#exportAllBtn")
    assert "# Ep One" in page.input_value("#allExport")

    # 3. Record: consent, live transcript, clips by voice, stop, draft.
    nav("record")
    page.click("#recBtn")
    assert "agreed to be recorded" in page.inner_text("#recStatus")
    page.check("#consent")
    page.fill("#recTitle", "Test chat")
    page.click("#recBtn")
    page.wait_for_selector("#recDot", state="visible")
    page.wait_for_timeout(1500)
    page.evaluate("__say('we talked about onboarding')")
    page.wait_for_timeout(1200)
    page.evaluate("__say('the stuck list idea')")
    assert "onboarding" in page.inner_text("#liveTranscript")
    assert "Clipped 0:00" in command("save that")
    assert "Note added to the clip" in command("note that great idea")
    assert "1 saved from this recording" in command("what have I saved?")
    assert "can't rewind" in command("go back 30 seconds")
    nav("notes")
    assert "recording" in page.inner_text("#quickTarget")
    nav("record")
    page.click("#recBtn")
    page.wait_for_selector("#recDetail", state="visible")
    assert page.input_value("#recName") == "Test chat"
    assert page.locator("#recTranscript .line").count() == 2
    assert page.locator("#recClips .clip").count() == 1 and page.input_value("#recClips textarea") == "great idea"
    assert page.get_attribute("#recDownload", "download") == "Test chat.webm"
    assert page.evaluate("$('recAudio').src").startswith("blob:")
    page.wait_for_function("$('recAudio').readyState >= 1")

    got = page.evaluate("Marker.get_recording()")
    assert "Test chat" in got["message"] and any("onboarding" in i for i in got["items"]) and any("great idea" in i for i in got["items"])
    msg = page.evaluate("Marker.save_episode_draft({title:'T', description:'D', show_notes:'0:00 Intro'})")["message"]
    assert "draft saved" in msg
    assert page.input_value("#draftTitle") == "T" and page.input_value("#draftNotes") == "0:00 Intro"
    page.fill("#draftDesc", "")
    page.click("#draftFill")
    assert page.input_value("#draftDesc") == "great idea" and page.input_value("#draftTitle") == "T"
    page.wait_for_timeout(600)

    nav("notes")
    page.fill("#noteSearch", "")
    assert "Test chat" in page.inner_text("#allNotes")

    # Recordings and drafts survive a reload.
    nav("record")
    page.reload()
    page.wait_for_selector("#recList .rec-row")
    page.locator("#recList .rec-row").first.click()
    assert page.input_value("#draftDesc") == "great idea" and page.evaluate("$('recAudio').src").startswith("blob:")
    page.click("#recDelete")
    page.click("#recDelete")
    page.wait_for_selector("#recHome", state="visible")
    assert "No recordings yet" in page.inner_text("#recList")

    # Narrow screens: no sideways scrolling.
    page.set_viewport_size({"width": 375, "height": 800})
    for v in ["podcasts", "notes", "record"]:
        nav(v)
        assert page.evaluate("document.documentElement.scrollWidth - innerWidth") <= 0, v

    assert not errors, errors
    browser.close()

print("App test passed")
