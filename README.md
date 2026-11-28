# x26-hackathon: MRKR

MRKR saves the parts of a podcast worth keeping, with your comment on each. Press the VoiceOS key and say "save that": MRKR pauses the episode, keeps the last 30 seconds with its timestamp, and attaches what you say next.

**Live demo:** https://njauyeung.github.io/x26-hackathon/ (runs without VoiceOS; type commands in the bar at the bottom)

## Sections

| Section | What it does |
|---|---|
| Podcasts | Search Apple's podcast directory, browse shows by cover art, open an episode. Paste a Spotify episode link, load your own file, or try the sample. Shows the publisher's transcript and episode details when available. |
| Notes | Every saved moment and clip in one place. Quick notes by typing or dictation, search, Markdown export. |
| Record | Record a conversation (with everyone's consent), clip moments as you go, then turn it into an episode draft. |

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
- Tests use stand-ins for Spotify's player, Apple's directory, the microphone and speech recognition.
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
