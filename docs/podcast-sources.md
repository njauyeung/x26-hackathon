# Where podcasts come from

## Apple Podcasts directory

Search and episode lists use Apple's Search API (`itunes.apple.com/search` and `/lookup`), loaded as JSONP. Docs: https://performance-partners.apple.com/search-api

- Episodes play from the show's own audio file (`episodeUrl`).
- `episodeUrl`, `feedUrl`, `artworkUrl600`, `episodeGuid` and `description` are used in practice but aren't in Apple's documentation, so they may change.
- Apple's terms say artwork and previews are for promoting the content, next to a link to Apple's store. MRKR shows **Listen on Apple Podcasts** on each show and episode. Check the terms before any launch.
- About 20 requests a minute are allowed.

## Library rows

- **Top podcasts** comes from Apple's chart feed (`rss.applemarketingtools.com`), for the country in your browser's language setting (Canada by default). If the feed blocks the page, the row is hidden, or loaded through the local server when MRKR runs on your computer.
- Category rows are Apple searches for Business, Technology, News, Comedy, True crime and Health, cached for an hour.
- **Your shows on Spotify** appears once Spotify is connected.

## Transcripts and episode details

- Details (date, length, genre, description) come from Apple's lookup.
- Transcripts come from the show's own feed, when the publisher adds a `<podcast:transcript>` tag (VTT, SRT or JSON). See https://podcastindex.org/namespace/1.0#transcript
- Many feeds block requests from other websites. On GitHub Pages those transcripts won't load. Run MRKR on your computer (`npm start`) and the local server reads the feed instead.
- Transcripts are shown for your own listening and notes. Keep excerpts in exports private.

## Spotify

See `spotify.md`. Spotify doesn't offer transcripts to other apps, and MRKR doesn't create them.
