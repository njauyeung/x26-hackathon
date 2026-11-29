"""Library, Spotify sign-in, now playing, follow mode and the note box.
Apple, Spotify's accounts and Web API, and Spotify's player are stand-ins, so this needs no network
and doesn't show how the real services behave. Set CHROME_PATH to use an installed Chrome."""
import json
import os
import pathlib
import urllib.parse

from playwright.sync_api import sync_playwright

WEB = pathlib.Path(__file__).resolve().parent.parent / "web"
ORIGIN = "https://mrkr.test"
APP = ORIGIN + "/"
CLIENT = "0123456789abcdef0123456789abcdef"
EP_ID, SHOW_ID = "E" * 22, "S" * 22
IMG = [{"url": "https://i.scdn.co/image/test", "width": 300, "height": 300}]
SP_SHOW = {"id": SHOW_ID, "name": "Spotify Show", "publisher": "Pub", "images": IMG, "external_urls": {"spotify": "https://open.spotify.com/show/" + SHOW_ID}}
SP_EP = {"id": EP_ID, "name": "Playing Episode", "description": "About it.", "release_date": "2026-11-20", "duration_ms": 3_600_000, "images": IMG, "show": SP_SHOW}
CHART = {"feed": {"results": [{"id": "900", "name": "Chart Show", "artistName": "Chart Host", "artworkUrl100": "https://is1-ssl.mzstatic.com/a/100x100bb.jpg", "url": "https://podcasts.apple.com/x"}]}}
IFRAME_API = """
window.__embed = [];
window.onSpotifyIframeApiReady({ createController(slot, o, ready) {
  window.__embedUri = o.uri; const box = document.createElement('div'); box.textContent = 'player'; slot.replaceWith(box);
  ready({ addListener(){}, destroy(){ box.remove(); }, pause(){}, resume(){}, seek(){} });
}});
"""

state = {"progress": 754_000, "playing": True, "pause_status": 204, "calls": [], "token_bodies": []}

def files(route):
    path = urllib.parse.urlparse(route.request.url).path.lstrip("/") or "index.html"
    f = WEB / path
    if not f.is_file():
        return route.fulfill(status=404, body="")
    kind = {"html": "text/html", "js": "text/javascript", "css": "text/css"}[f.suffix[1:]]
    route.fulfill(content_type=kind, body=f.read_text())

def accounts(route):
    url = urllib.parse.urlparse(route.request.url)
    if url.path == "/authorize":
        q = urllib.parse.parse_qs(url.query)
        state["authorize"] = q
        back = q["redirect_uri"][0] + "?" + urllib.parse.urlencode({"code": "the-code", "state": q["state"][0]})
        return route.fulfill(status=302, headers={"Location": back})
    if url.path == "/api/token":
        state["token_bodies"].append(urllib.parse.parse_qs(route.request.post_data))
        return route.fulfill(content_type="application/json", headers={"Access-Control-Allow-Origin": "*"},
            body=json.dumps({"access_token": "tok", "refresh_token": "ref", "expires_in": 3600}))
    route.fulfill(status=404)

def api(route):
    req = route.request
    url = urllib.parse.urlparse(req.url)
    path, q = url.path.removeprefix("/v1"), urllib.parse.parse_qs(url.query)
    cors = {"Access-Control-Allow-Origin": "*"}
    if req.method == "OPTIONS":
        return route.fulfill(status=204, headers={**cors, "Access-Control-Allow-Headers": "authorization", "Access-Control-Allow-Methods": "GET,PUT"})
    assert req.headers.get("authorization") == "Bearer tok"
    ok = lambda body: route.fulfill(content_type="application/json", headers=cors, body=json.dumps(body))
    if req.method == "PUT":
        state["calls"].append((path, q.get("position_ms", [None])[0]))
        if path == "/me/player/pause":
            if state["pause_status"] != 204:
                return route.fulfill(status=state["pause_status"], headers=cors, body="{}")
            state["playing"] = False
        if path == "/me/player/play":
            state["playing"] = True
        if path == "/me/player/seek":
            state["progress"] = int(q["position_ms"][0])
        return route.fulfill(status=204, headers=cors)
    if path == "/me/player":
        return ok({"is_playing": state["playing"], "progress_ms": state["progress"], "currently_playing_type": "episode", "item": SP_EP})
    if path == "/me/shows":
        return ok({"items": [{"show": SP_SHOW}]})
    if path == "/search":
        return ok({"shows": {"items": [SP_SHOW, None]}})
    if path == f"/shows/{SHOW_ID}/episodes":
        return ok({"items": [{k: v for k, v in SP_EP.items() if k != "show"}]})
    if path == f"/episodes/{EP_ID}":
        return ok(SP_EP)
    route.fulfill(status=404, headers=cors)

def itunes(route):
    q = urllib.parse.parse_qs(urllib.parse.urlparse(route.request.url).query)
    term = q.get("term", [""])[0]
    shows = [{"collectionId": 100 + i, "collectionName": f"{term} show {i}", "artistName": "Host", "artworkUrl600": None} for i in range(3)]
    route.fulfill(content_type="text/javascript", body=f"{q['callback'][0]}({json.dumps({'results': shows})})")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get("CHROME_PATH"))
    page = browser.new_page(viewport={"width": 1200, "height": 900})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route(ORIGIN + "/**", files)
    page.route("https://accounts.spotify.com/**", accounts)
    page.route("https://api.spotify.com/**", api)
    page.route("https://itunes.apple.com/**", itunes)
    page.route("https://rss.applemarketingtools.com/**", lambda r: r.fulfill(content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps(CHART)))
    page.route("https://open.spotify.com/embed/iframe-api/v1", lambda r: r.fulfill(content_type="text/javascript", body=IFRAME_API))
    page.route("https://open.spotify.com/oembed**", lambda r: r.abort())
    page.route("https://i.scdn.co/**", lambda r: r.abort())
    page.route("https://is1-ssl.mzstatic.com/**", lambda r: r.abort())
    page.goto(APP)

    def command(text):
        page.evaluate("document.getElementById('typeBox').open = true")
        page.fill("#cmd", text)
        page.press("#cmd", "Enter")
        page.wait_for_timeout(150)
        return page.inner_text("#card")

    # Header: no underline under the wordmark.
    assert page.evaluate("getComputedStyle(document.querySelector('.wordmark')).backgroundImage") == "none"

    # Library: chart and categories as rows of cards; no separate link box.
    page.wait_for_selector("#row-top .card")
    assert "Chart Show" in page.inner_text("#row-top")
    assert page.locator("#rows .lib-row").count() == 1 and page.locator("#cats button").count() == 12
    page.get_by_role("button", name="Business").click()
    page.wait_for_selector("#shows .card")
    assert "Business show 0" in page.inner_text("#shows")
    page.click("#clearSearch")
    assert page.locator("#spotifyLink").count() == 0
    assert page.is_visible("#spotifyConnect")
    assert page.inner_text("#npTitle") == "Nothing playing" and page.is_disabled("#npPlay")

    # Connect: setup first, then PKCE sign-in.
    page.click("#spConnectBtn")
    assert page.is_visible("#spotifySetup") and page.inner_text("#spRedirect") == APP
    page.fill("#spClientId", "nope")
    page.press("#spClientId", "Enter")
    assert "32 letters" in page.inner_text("#card")
    page.fill("#spClientId", CLIENT)
    page.press("#spClientId", "Enter")
    page.wait_for_selector("#row-spotify .card")
    auth = state["authorize"]
    assert auth["client_id"] == [CLIENT] and auth["code_challenge_method"] == ["S256"] and "user-modify-playback-state" in auth["scope"][0]
    body = state["token_bodies"][0]
    assert body["grant_type"] == ["authorization_code"] and body["code"] == ["the-code"] and len(body["code_verifier"][0]) >= 43
    assert "code=" not in page.url
    assert "Spotify connected" in page.inner_text("#card")
    assert not page.is_visible("#spotifyConnect")

    # Now playing on your Spotify.
    page.wait_for_selector("#nowPlaying:not([hidden])")
    assert "Playing Episode" in page.inner_text("#nowPlaying") and "12:34" in page.inner_text("#nowPlaying")

    # Follow along in the Spotify app.
    page.get_by_role("button", name="Take notes on this").click()
    page.wait_for_function("document.getElementById('posStatus').textContent.includes('in your Spotify app')")
    assert page.inner_text("#npTitle") == "Playing Episode" and page.inner_text("#epTitle") == "Playing Episode"
    assert page.locator("#epArt img").count() == 1
    assert page.inner_text("#npPlay") == "Pause"
    assert "“Save that” keeps 12:" in page.inner_text("#savePreview")

    # Typing a note: saved at the moment typing started, without pausing.
    page.evaluate("document.getElementById('typeBox').open = true")
    page.fill("#cmd", "great point about pricing")
    assert page.inner_text("#savePreview").startswith("Saves ")
    page.press("#cmd", "Enter")
    page.wait_for_timeout(150)
    assert "Saved 12:" in page.inner_text("#card") and "Paused" not in page.inner_text("#card")
    assert "Great point about pricing" in page.inner_text(".moment .note")
    assert state["calls"] == []

    # Voice-style commands: save pauses, go plays, back seeks.
    assert "Paused" in command("save that")
    assert state["calls"][-1][0] == "/me/player/pause"
    page.wait_for_function("document.getElementById('npPlay').textContent === 'Play'")
    assert "Playing" in command("go")
    assert state["calls"][-1][0] == "/me/player/play"
    assert "Moved back" in command("go back 30 seconds")
    assert state["calls"][-1][0] == "/me/player/seek" and 720_000 <= int(state["calls"][-1][1]) <= 730_000
    page.click("#npPlay")
    page.wait_for_timeout(150)
    assert state["calls"][-1][0] == "/me/player/pause"
    state["pause_status"] = 403
    command("go")
    command("pause")
    assert "Premium" in page.inner_text("#card")
    state["pause_status"] = 204

    # Search both catalogs, open a Spotify show and episode.
    page.click("#backBtn")
    page.fill("#searchInput", "design")
    page.press("#searchInput", "Enter")
    page.wait_for_selector("#spShows .card")
    assert page.locator("#spShows .card").count() == 1 and page.locator("#shows .card").count() == 3
    page.locator("#spShows .card").first.click()
    page.wait_for_selector(".ep-row")
    assert page.inner_text("#showTitle") == "Spotify Show" and page.inner_text("#showLink") == "Open in Spotify"
    page.get_by_role("button", name="Open Playing Episode").click()
    page.wait_for_function(f"window.__embedUri === 'spotify:episode:{EP_ID}'")
    assert page.inner_text("#epTitle") == "Playing Episode" and page.locator("#epArt img").count() == 1
    assert "Spotify Show" in page.inner_text("#showName")

    # Disconnect.
    page.click("#backBtn")
    page.click("#showBackBtn")
    page.locator("#spotifyStatus button").click()
    assert page.is_visible("#spotifyConnect") and page.locator("#row-spotify").count() == 0

    # Phone width: dock and library don't scroll sideways.
    page.set_viewport_size({"width": 375, "height": 800})
    page.click("#clearSearch")
    assert page.evaluate("document.documentElement.scrollWidth - innerWidth") <= 0

    assert not errors, errors
    browser.close()

print("Catalog test passed")
