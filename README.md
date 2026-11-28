# x26-hackathon: Marker

Marker is a podcast companion for people who listen while working. You save a moment, add why it mattered, trim it and export your notes.

## Run it

```bash
python3 -m http.server 8000 --directory web
```

Open http://localhost:8000. It's a single HTML file with no build step. Fonts load from Google Fonts and fall back to system fonts offline.

## What works

- A made-up sample episode (text only, with a clock standing in for audio)
- Your own audio file, with an optional .vtt or .srt transcript
- Typed commands that stand in for voice: save, rewind, note, next step, list
- Editing saved moments: note, next step, start and end, delete and undo
- Markdown export
- Moments kept in your browser's local storage

## Not built yet

- VoiceOS connection
- Server or API
- Transcription and AI summaries
- RSS feed loading

## Layout

| Path | What it is |
|---|---|
| `web/index.html` | The web app |
| `docs/product-brief.md` | Draft problem statement and first version scope |
| `docs/voiceos-plan.md` | Integration plan and the tests to run first |
| `tests/smoke_test.py` | Browser smoke test |

## Test

```bash
pip install playwright && playwright install chromium
python3 tests/smoke_test.py
```

## How we work

Make a branch for each change and open a pull request into `main`.

## Content rules

Use only episodes you recorded or have permission to use. Don't commit audio, transcripts of other people's shows, or API keys.
