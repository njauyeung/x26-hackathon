# VoiceOS plan (MRKR)

The code is written and tested with a standard MCP client. It hasn't run inside VoiceOS.

## Path

Web player (position and transcript) <-> `server/bridge.mjs` <-> `server/mcp.mjs` <-> VoiceOS

The web app exposes these functions on `window.Marker`:

| Function | Purpose |
|---|---|
| `save_moment` | Save the seconds before a position |
| `rewind` | Move playback back |
| `add_note` | Add a note or next step to the latest moment |
| `list_moments` | List saved moments |
| `pause_episode`, `resume_episode` | Pause and resume |
| `start_recording`, `stop_recording` | Record a conversation in the browser |
| `get_recording`, `save_episode_draft` | Let VoiceOS's assistant draft an episode from a recording |

Full list and approval cards: `api.md`.

The MCP server sends each call to the bridge, which passes it to the most recently connected tab. Export is a button in the app and has no voice tool.

## Known gaps

- **Saving pauses.** `save_moment` pauses the episode, Spotify included, so you can add a comment. On Spotify this goes against its developer policy; see `spotify.md`.
- **Spotify position.** Saving and going back work only after the player has reported a position.
- **Approval cards.** VoiceOS's docs require a confirmation for tools that create or change things, so `save_moment` and `add_note` declare one. This adds a step to "save that". VoiceOS has a per-tool "Asks first" setting.
- **Late position.** A typed command uses the position from when you started typing. A voice tool call uses the position when it reaches the player, after speech, agent time and any approval. The saved passage may start or end late. A transcript hook might record the position earlier; this isn't built.
- **Manifest.** Written from the public manifest docs. Not checked with the VoiceOS validator.
- **Local only.** The bridge listens on 127.0.0.1 and rejects other websites' requests. It has no password, so other programs on the same computer can call it.
- **Port.** `MARKER_PORT` changes the port. It must be set for both the bridge and the MCP server.

## Test first

0. Install from folder and check that VoiceOS accepts the manifest and can start `node`.
1. While working in another app, say "save that" 10 times. Check that each command reaches the player, saves the right passage and keeps you in your work.
2. Check whether episode audio interferes with commands. Use headphones.
3. Later: also measure how far the saved passage drifts, with and without the approval card. Then check that a dictation hook can swap a set phrase for a saved note and link within its 250 ms limit.

## Docs

- https://docs.voiceos.com/integrations/index.md
- https://docs.voiceos.com/integrations/hooks.md
- https://docs.voiceos.com/integrations/reference/limits.md
