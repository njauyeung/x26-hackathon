# Tools and API

MRKR has one set of tools. VoiceOS reaches them through the MCP server; other programs on your computer can use the REST API. Both go through `server/bridge.mjs` to the open MRKR tab, so `npm start` must be running and a MRKR tab open at http://127.0.0.1:4317.

| Tool | What it does | Approval card in VoiceOS |
|---|---|---|
| `save_moment` | Bookmarks the last 30 seconds (`seconds` changes it). `note` is VoiceOS's short summary of what you said; without one, the episode pauses. While recording, clips the recording instead. | Yes |
| `add_note` | Adds `text` to the latest bookmark's note. | Yes |
| `list_moments` | Lists moments in the open episode, or clips in a live recording. | No |
| `rewind`, `skip_forward` | Go back or skip ahead exactly `seconds` (default 30). | No |
| `play_podcast` | Plays a show or episode by name: on screen first, then Spotify and Apple search. | No |
| `find_podcasts` | Shows podcasts for a topic or category, or recommendations with no `query`, and returns them so VoiceOS can suggest some. | No |
| `list_episodes` | Lists the open show's episodes. | No |
| `pause_episode`, `resume_episode` | Pause and resume the open episode. | No |
| `start_recording` | Starts recording, if the consent box on the Record page is ticked. Optional `title`. | Yes |
| `stop_recording` | Stops and saves the recording. | No (to check with VoiceOS) |
| `get_recording` | Returns the open or latest recording's clips and transcript, so VoiceOS's assistant can write an episode. | No |
| `save_episode_draft` | Saves `title`, `description` and `show_notes` to that recording. | Yes |

## MCP

`voiceos.integration.json` runs `node server/mcp.mjs`. To say "write an episode from my recording", VoiceOS's assistant calls `get_recording`, writes the draft, then calls `save_episode_draft`; you approve it on a card.

## REST

```bash
curl http://127.0.0.1:4317/api/v1/tools
curl -X POST http://127.0.0.1:4317/api/v1/tools/save_moment \
  -H 'Content-Type: application/json' -d '{"note": "worth re-listening"}'
```

Each call returns `{ "message": "...", "items": [...] }`. Errors return `{ "error": "..." }` with status 400 (bad tool or arguments), 409 (no MRKR tab open) or 504 (the tab didn't answer).

## Limits

- Local only. The server listens on 127.0.0.1 and refuses requests from other websites, but it has no password: any program on your computer can call it.
- `POST /api/fetch` reads a public https file (a show's feed or transcript) for the page when that site blocks browsers. It refuses http, `localhost` and IP addresses, but doesn't check where a host name points or where a redirect goes.
