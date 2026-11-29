# Spotify

MRKR works with Spotify in two ways:

- **Embedded player.** Open a Spotify episode from search, your shows, or a pasted link (paste it in the search bar). Spotify's own player shows beside your notes.
- **Follow your Spotify app.** With Spotify connected, the library shows what's playing on your Spotify. **Take notes on this** opens it in MRKR, which reads your position every few seconds and can pause, play and skip back in your Spotify app. Pausing and skipping need Spotify Premium.

## Connect Spotify (one-time setup)

1. Go to https://developer.spotify.com/dashboard and choose **Create app**.
2. Under Redirect URIs, add `https://njauyeung.github.io/x26-hackathon/` and, for running locally, `http://127.0.0.1:4317/`.
3. Tick **Web API** and save. Copy the **Client ID** (it isn't a secret).
4. In MRKR, press **Connect Spotify** and paste the Client ID. To skip that step for everyone, set `SPOTIFY_CLIENT_ID` at the top of the Spotify section in `web/app.js`.

Sign-in uses PKCE, so there's no client secret anywhere. Tokens stay in your browser. In development mode, only Spotify accounts listed under **User Management** in the dashboard can sign in, and Spotify may require the app owner to have Premium.

Web API calls used: `/search` (shows), `/shows/{id}`, `/shows/{id}/episodes`, `/episodes/{id}`, `/me/shows`, `/me/player`, and `PUT /me/player/pause`, `/play`, `/seek`.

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
| **Goes against it.** Voice saves pause the player, and voice can play, pause and go back, in the embed and in your Spotify app through the Web API. Nathan chose this for the hackathon demo on 2026-11-28. | Developer Policy III.3 bars voice-enabled apps that let people control Spotify by voice |
| No transcripts, clips or summaries | Policy III.13 and III.14 bar analyzing Spotify content and training AI models on it |
| The player isn't altered and nothing from it is cached | Widget Terms IV.3.a and IV.2.c |
| Spotify search results sit next to Apple Podcasts results on one page, and titles and cover art are kept in your browser's MRKR history. This may count as combining services or storing metadata. | Policy III.5 and Widget Terms IV.1.g |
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
