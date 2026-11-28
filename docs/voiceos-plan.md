# VoiceOS plan

Not connected yet.

## Intended path

Web player (position and transcript) -> small backend -> MCP server -> VoiceOS

The web app exposes these functions on `window.Marker`:

| Function | Purpose |
|---|---|
| `save_moment` | Save the seconds before a position |
| `rewind` | Move playback back |
| `add_note` | Add a note or next step to the latest moment |
| `list_moments` | List saved moments |

The MCP server can't call these directly. It needs a backend that passes commands to the open player. Export is a button in the app and has no function here yet.

In the app, the position is captured when you start typing. We still need to find out when VoiceOS lets us capture it.

## Test first

1. While working in another app, say "save that" 10 times. Check that each command reaches the player, saves the right passage and keeps you in your work.
2. Check whether episode audio interferes with commands. Use headphones.
3. Later: check that a dictation hook can swap a set phrase for a saved note and link within its 250 ms limit.

## Docs

- https://docs.voiceos.com/integrations/index.md
- https://docs.voiceos.com/integrations/hooks.md
- https://docs.voiceos.com/integrations/reference/limits.md
