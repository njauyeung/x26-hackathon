# x26-hackathon: Marker

Marker is a podcast companion for people who listen while working. You save a moment, add why it mattered, trim it and export your notes.

## Run it

```bash
npm install
npm start
```

Open http://127.0.0.1:4317. The app is a single HTML file with no build step. Fonts load from Google Fonts and fall back to system fonts offline.

## Connect VoiceOS (untested in VoiceOS)

1. Keep `npm start` running and the Marker tab open.
2. In VoiceOS, go to Settings > Agent Mode > Integrations > Install from folder, and pick this repository's folder.
3. VoiceOS runs `server/mcp.mjs` using `voiceos.integration.json`.

See `docs/voiceos-plan.md` for what to check.

## What works

- A made-up sample episode (text only, with a clock standing in for audio)
- Your own audio file, with an optional .vtt or .srt transcript
- Typed commands that stand in for voice: save, rewind, note, next step, list
- Editing saved moments: note, next step, start and end, delete and undo
- Markdown export
- Moments kept in your browser's local storage

## Not built yet

- A confirmed VoiceOS connection (the code is here but hasn't run inside VoiceOS)
- VoiceOS result cards
- Transcription and AI summaries
- RSS feed loading

## Layout

| Path | What it is |
|---|---|
| `web/index.html` | The web app |
| `server/bridge.mjs` | Local server for the app; passes tool calls to the open tab |
| `server/mcp.mjs` | MCP server with the four voice tools |
| `voiceos.integration.json` | VoiceOS manifest |
| `docs/product-brief.md` | Draft problem statement and first version scope |
| `docs/voiceos-plan.md` | Integration plan and the tests to run first |
| `tests/` | Browser and connection tests |

## Test

```bash
npm install
pip install playwright && playwright install chromium
npm test
```

## How we work

Make a branch for each change and open a pull request into `main`.

## Content rules

Use only episodes you recorded or have permission to use. Don't commit audio, transcripts of other people's shows, or API keys.
