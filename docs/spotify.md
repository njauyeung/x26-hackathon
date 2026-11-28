# Spotify episodes

You paste an episode link. The page shows Spotify's own embedded player beside your notes.

This hasn't been tried with Spotify's real player. The automated test uses a stand-in.

## What the page does

- Loads Spotify's iFrame API only after you open a Spotify link: https://developer.spotify.com/documentation/embeds/references/iframe-api
- Reads `position` and `duration` from the `playback_update` event to timestamp your notes.
- Pauses the player when you save a moment, by voice or on the page, so you can add your comment.
- Voice commands also play, pause and go back (`resume`, `pause`, `seek`). **Jump to start** seeks to a saved moment.
- Saves the episode link, times, your notes and the name you type. It doesn't copy Spotify's titles, artwork or audio.
- If the script doesn't load, shows the plain embed. You type the time yourself.

## Rules, and where the demo goes against them

This is product planning, not legal advice. Checked on 2026-11-28.

| Choice | Related rule |
|---|---|
| **Goes against it.** Voice saves pause the player, and voice can play, pause and go back. Nathan chose this for the hackathon demo on 2026-11-28. | Developer Policy III.3 bars voice-enabled apps that let people control Spotify by voice |
| No transcripts, clips or summaries | Policy III.13 and III.14 bar analyzing Spotify content and training AI models on it |
| The player isn't altered and nothing from it is cached | Widget Terms IV.3.a and IV.2.c |
| A Spotify episode is never mixed with other audio | Policy III.5 and Widget Terms IV.2.f restrict combining with other services |

- Developer Policy: https://developer.spotify.com/policy
- Widget Terms: https://developer.spotify.com/documentation/embeds/terms

## Open question: ask Spotify

Neither document above mentions reading the playback position, and the Widget Terms bar uses that aren't expressly authorized. The rules on voice-enabled apps and on combining services could also be read more broadly than we've read them. Voice control of the player goes against Policy III.3 as written; remove it or get Spotify's written OK before anything beyond the demo. Typing the time by hand doesn't depend on reading the position.

## Check with your own link

Run `npm start`, open http://127.0.0.1:4317 and paste a link.

1. Does the full episode play, or only a preview? Try signed in to Spotify and signed out.
2. After you press play, does the "MRKR sees you at" time match the player? Check again after skipping and pausing.
3. Does "save that" save the right 30 seconds, and pause the player?
4. Does **Jump to start** go to the right place?
5. Do ads in the episode shift saved times between visits?
