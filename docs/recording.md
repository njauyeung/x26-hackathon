# Recording a conversation

The Record section records in your browser. VoiceOS doesn't give integrations access to raw audio, so it can't record by itself. It can start, stop and clip a recording that's open in MRKR, and help write an episode from it.

## How it works

1. Tick the consent box. MRKR won't record without it, from the page or by voice.
2. Press **Start recording**, or say "start recording".
3. Press **Clip last 30s** or say "save that" to keep a moment. Say "note" and your comment to attach it.
4. Press **Stop recording**. The recording, its transcript and clips are saved in this browser (IndexedDB).
5. In VoiceOS, say "write an episode from my recording". Its assistant reads the transcript and clips, then fills the episode draft after you approve. **Fill empty fields from clips** is a simple template you can use without VoiceOS.
6. **Download audio** saves a .webm file (.m4a in Safari). Most podcast hosts want MP3: `ffmpeg -i in.webm out.mp3`.

## Consent and privacy

- Recording laws differ by place. Some require everyone's consent. The box is a reminder, not legal cover.
- The live transcript uses the browser's speech service. In Chrome, audio goes to Google. Untick the box to record without it.
- Nothing is uploaded by MRKR. If you close the tab during a recording, that recording is lost.
