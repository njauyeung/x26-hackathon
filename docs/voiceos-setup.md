# Connect MRKR to VoiceOS

A web page can't add itself to VoiceOS. VoiceOS talks to MRKR through the integration in this folder, so it has to be installed once on your Mac.

## One-time setup

1. Install Node.js 20 or later from https://nodejs.org.
2. Get the code and install it:
   ```bash
   git clone https://github.com/njauyeung/x26-hackathon.git
   cd x26-hackathon
   git checkout feature/voiceos-connect   # or main, once the pull requests are merged
   npm install
   ```
3. Add it to VoiceOS. Which menu you have depends on your VoiceOS version:
   - **Apps > Custom > Build anything > Create**: paste the launch command that this prints (run it inside the folder). VoiceOS connects it as a custom MCP server, without its AI builder:
     ```bash
     echo "node $(pwd)/server/mcp.mjs"
     ```
     Added this way, VoiceOS uses MRKR's tools but not `voiceos.integration.json`, so there are no approval cards.
   - **Settings > Agent Mode > Integrations > Install from folder** (developer preview): pick the folder.
   - **Settings > Integrations > Custom Integrations > Add**: name it `MRKR` and paste the launch command that this prints (run it inside the folder):
     ```bash
     echo "$(which node) $(pwd)/server/mcp.mjs"
     ```

## Using it

- Press your VoiceOS key and say, for example, "play Hard Fork in MRKR", "pause", "rewind 45 seconds", or "save that, the pricing point is the whole argument".
- VoiceOS starts MRKR's local server by itself. You don't need `npm start`.
- If no MRKR tab is open, MRKR opens http://127.0.0.1:4317 in your browser. Say the command again once it has loaded.
- The public site (https://njauyeung.github.io/x26-hackathon/) works too, on the same computer. The first time, Chrome asks whether the site may access apps on this device; choose **Allow**. Safari may block it; use the local address instead.
- The bottom bar shows **VoiceOS connected** with a green dot when commands can reach the page.
- VoiceOS shows each answer in its notch. MRKR's own result cards aren't built yet, so answers are plain text.

## If it doesn't work

- **"VoiceOS not connected" stays on:** check that MRKR is installed and enabled in VoiceOS, then press **Reload** on the integration. You can also run `npm start` yourself.
- **VoiceOS can't start the integration:** apps opened from the Dock may not find `node`. Run `which node` in Terminal and put that full path in `voiceos.integration.json` in place of `"node"` (for example `/opt/homebrew/bin/node`). Then Reload. Don't commit that change.
- **Port in use:** another program has 4317. Set `MARKER_PORT` for both the server and the page, or free the port.
- **Approval cards:** saving a bookmark asks for approval by default. VoiceOS has a per-tool "Asks first" setting.

Untested: this hasn't been run inside VoiceOS yet. VoiceOS's docs don't say which folder the integration runs from; MRKR assumes its own folder, as VoiceOS's example does.
