# x26-hackathon: MRKR

MRKR saves the parts of a podcast worth keeping, with your comment on each. Press the VoiceOS key and say "save that": MRKR pauses the episode, keeps the last 30 seconds with its timestamp, and attaches what you say next.

**Live demo:** https://njauyeung.github.io/x26-hackathon/ (runs without VoiceOS; type commands in the bar at the bottom)

## Sections

| Section | What it does |
|---|---|
| Podcasts | A library of shows by cover art: your Spotify shows, Apple's top chart and categories. One search bar for Spotify and Apple Podcasts, which also takes a pasted Spotify episode link. Shows what's playing on your Spotify and lets MRKR follow it. Publisher transcripts and episode details when available. |
| Notes | Every saved moment and clip in one place. Quick notes by typing or dictation, search, Markdown export. |
| Record | Record a conversation (with everyone's consent), clip moments as you go, then turn it into an episode draft. |

## Using it by voice

With VoiceOS, press your voice key and talk. Without it, press **Speak** at the bottom (or `m`). Typing is tucked under **Type instead**.

| Say | What happens |
|---|---|
| “play Hard Fork” | Plays a show or episode on screen with that name, or searches Spotify and Apple Podcasts |
| “pause”, “play” or “go” | Pause or resume |
| “rewind 45 seconds”, “skip”, “skip a minute” | Moves by exactly that much (30 seconds if you don't say) |
| “save that, the pricing point is the whole argument” | Bookmarks the last 30 seconds with your thought as the note. VoiceOS summarizes what you said. |
| “save that” | Bookmarks and pauses, so you can say your thought next |
| anything else while an episode is open | Becomes a note on a new bookmark |
| “recommend something about AI”, “browse comedy” | Shows matching podcasts; VoiceOS suggests a few |
| “which episodes are there?” | Lists the open show's episodes |
| “review my notes” | Reads back your bookmarks in order |

Bookmarks appear as numbered pins on the timeline and as a list under the player. When an episode ends, MRKR points you to them in order.

## Run it on your computer

```bash
npm install
npm start
```

Open http://127.0.0.1:4317. Running it yourself adds two things the public page can't do: the VoiceOS connection, and transcripts from feeds that block websites.

## Connect VoiceOS (untested in VoiceOS)

1. Keep `npm start` running and a MRKR tab open.
2. In VoiceOS, go to Settings > Agent Mode > Integrations > Install from folder, and pick this repository's folder.
3. VoiceOS runs `server/mcp.mjs` using `voiceos.integration.json`.

VoiceOS dictation types into any MRKR text box as it would anywhere else.

## Not built or not tested yet

- Nothing has run inside VoiceOS. The manifest follows the public docs.
- Tests use stand-ins for Spotify (sign-in, Web API, player), Apple's directory, the microphone and speech recognition.
- Spotify needs a developer app and its Client ID before Connect Spotify works (see `docs/spotify.md`).
- No AI summaries outside VoiceOS. No transcripts for Spotify episodes.

## Docs

| File | About |
|---|---|
| `docs/api.md` | The tools, MCP and REST API |
| `docs/podcast-sources.md` | Apple directory, transcripts and their limits |
| `docs/spotify.md` | Spotify links and Spotify's rules |
| `docs/recording.md` | Recording, consent and privacy |
| `docs/voiceos-plan.md` | VoiceOS gaps and what to test first |
| `docs/product-brief.md` | Draft problem statement |

## Layout

| Path | What it is |
|---|---|
| `web/` | The site: `index.html`, `styles.css`, `app.js` |
| `server/bridge.mjs` | Local server, tool relay, REST API |
| `server/mcp.mjs` | MCP server for VoiceOS |
| `voiceos.integration.json` | VoiceOS manifest |
| `tests/` | Browser and connection tests |

## Test

```bash
npm install
pip install playwright && playwright install chromium
npm test
```

## How we work

One branch per change, with a pull request. The public demo is published from the `gh-pages` branch.

## Content rules

Load audio files only if you recorded them or may use them. Don't commit audio, other people's transcripts or API keys.
