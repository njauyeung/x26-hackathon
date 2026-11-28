# Spotify episodes

You paste an episode link. The page shows Spotify's own embedded player beside your notes.

This hasn't been tried with Spotify's real player. The automated test uses a stand-in.

## What the page does

- Loads Spotify's iFrame API only after you open a Spotify link: https://developer.spotify.com/documentation/embeds/references/iframe-api
- Reads `position` and `duration` from the `playback_update` event to timestamp your notes.
- Moves the player only when you click **Jump to start** (`resume`, then `seek`). Spotify's launch post describes buttons that play a segment of an episode: https://developer.spotify.com/blog/2022-03-31-iframe-api
- Saves the episode link, times, your notes and the name you type. It doesn't copy Spotify's titles, artwork or audio.
- If the script doesn't load, shows the plain embed. You type the time yourself.

## What it doesn't do, and why

This is product planning, not legal advice. Checked on 2026-11-28.

| Choice | Related rule |
|---|---|
| No voice or typed command plays, pauses or seeks a Spotify episode | Developer Policy III.3 bars voice-enabled apps that let people control Spotify by voice |
| No transcripts, clips or summaries | Policy III.13 and III.14 bar analyzing Spotify content and training AI models on it |
| The player isn't altered and nothing from it is cached | Widget Terms IV.3.a and IV.2.c |
| A Spotify episode is never mixed with other audio | Policy III.5 and Widget Terms IV.2.f restrict combining with other services |

- Developer Policy: https://developer.spotify.com/policy
- Widget Terms: https://developer.spotify.com/documentation/embeds/terms

## Open question: ask Spotify

Neither document above mentions reading the playback position, and the Widget Terms bar uses that aren't expressly authorized. The rules on voice-enabled apps and on combining services could also be read more broadly than we've read them. Get an answer from Spotify before this goes beyond a prototype. Typing the time by hand doesn't depend on reading the position.

## Check with your own link

Run `npm start`, open http://127.0.0.1:4317 and paste a link.

1. Does the full episode play, or only a preview? Try signed in to Spotify and signed out.
2. After you press play, does the "Marker sees you at" time match the player? Check again after skipping and pausing.
3. Does "save that" save the right 45 seconds?
4. Does **Jump to start** go to the right place?
5. Do ads in the episode shift saved times between visits?
