// MCP server (stdio). Each tool is forwarded to the local bridge.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const BRIDGE = `http://127.0.0.1:${process.env.MARKER_PORT || 4317}`;
const PAGE = process.env.MARKER_PAGE || `${BRIDGE}/`;
const BRIDGE_FILE = fileURLToPath(new URL("./bridge.mjs", import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Is the bridge running, and is a MRKR tab connected to it?
async function status() {
  try {
    const r = await fetch(`${BRIDGE}/api/v1/tools`, { signal: AbortSignal.timeout(1500) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
// VoiceOS starts this server, so it starts the bridge too: no separate "npm start".
async function ensureBridge() {
  if (await status()) return true;
  spawn(process.execPath, [BRIDGE_FILE], { detached: true, stdio: "ignore", env: process.env }).unref();
  for (let i = 0; i < 24; i++) { await sleep(250); if (await status()) return true; }
  return false;
}
// Opens MRKR in the default browser when a voice command arrives and no tab is open.
let openedAt = 0;
function openPage() {
  if (process.env.MARKER_NO_OPEN || Date.now() - openedAt < 30000) return false;
  openedAt = Date.now();
  const [cmd, args] = process.platform === "darwin" ? ["open", [PAGE]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", PAGE]] : ["xdg-open", [PAGE]];
  spawn(cmd, args, { detached: true, stdio: "ignore" }).on("error", () => {}).unref();
  return true;
}
async function waitForTab(ms) {
  for (let t = 0; t < ms; t += 400) { if ((await status())?.playerOpen) return true; await sleep(400); }
  return false;
}
const server = new McpServer({ name: "mrkr", version: "0.3.0" });

async function forward(tool, args) {
  const reply = (text, isError = false) => ({ content: [{ type: "text", text }], isError });
  const post = () => fetch(`${BRIDGE}/api/command`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tool, args }),
    signal: AbortSignal.timeout(20000),
  });
  if (!(await ensureBridge())) return reply("MRKR's local server didn't start. Run npm start in the MRKR folder.", true);
  let res;
  try { res = await post(); } catch { return reply("Can't reach MRKR's local server. Run npm start in the MRKR folder.", true); }
  if (res.status === 409 && openPage()) {   // no MRKR tab: open one, then try once more
    if (await waitForTab(10000)) { try { res = await post(); } catch {} }
    else return reply("I opened MRKR in your browser. Say that again once it has loaded.", true);
  }
  const body = await res.json();
  if (!res.ok) return reply(body.error, true);
  return reply([body.message, ...(body.items ?? [])].join("\n"));
}

const register = (name, description, inputSchema) =>
  server.registerTool(name, { description, inputSchema }, (args) => forward(name, args));

register("save_moment",
  "Bookmark the last 30 seconds of the podcast at the current time. Use when the user says save that, bookmark this, or similar. If they also said what they think, put a one- or two-sentence summary of their words in note: first person, their meaning, no new facts. With no note, the episode pauses so they can speak one.",
  {
    seconds: z.number().int().min(5).max(300).optional().describe("Seconds to keep before the current position. Defaults to 30."),
    note: z.string().max(2000).optional().describe("A one- or two-sentence summary of what the user said about this moment, in the first person."),
  });
register("rewind", "Go back in the episode by exactly the number of seconds the user said, such as 30 or 45. Defaults to 30.",
  { seconds: z.number().int().min(1).max(3600).optional().describe("Seconds to go back, exactly as the user said.") });
register("skip_forward", "Skip ahead in the episode by exactly the number of seconds the user said. Defaults to 30.",
  { seconds: z.number().int().min(1).max(3600).optional().describe("Seconds to skip ahead, exactly as the user said.") });
register("add_note", "Add to the note on the latest bookmark. Use when the user adds a thought about the moment they just saved. Summarize their words in one or two sentences, first person.",
  { text: z.string().min(1).max(2000).describe("A short first-person summary of what the user added.") });
register("list_moments", "List the user's bookmarks in the open episode, in order, with their notes. Use to review notes or answer what they saved.", {});
register("play_podcast", "Play a podcast or episode by name. Looks first at the shows and episodes on the MRKR screen, then searches Spotify and Apple Podcasts, and starts the newest episode of a show. Use for 'play X'.",
  { query: z.string().min(1).max(200).describe("The show or episode name the user said.") });
register("find_podcasts", "Search or browse podcasts and show them on the MRKR screen. Use when the user wants a category, a topic, or recommendations. With no query, suggests shows like the ones they listen to. Read the results and recommend two or three with a short reason.",
  { query: z.string().max(200).optional().describe("A topic, category or show name. Leave out for recommendations.") });
register("list_episodes", "List the episodes of the show open in MRKR, newest first, so you can suggest one or play it with play_podcast.", {});
register("pause_episode", "Pause the podcast that is playing in MRKR.", {});
register("resume_episode", "Resume the podcast in MRKR after a pause.", {});
register("start_recording",
  "Start recording the user's conversation in the Marker tab. Only use when the user asks to record. Everyone in the conversation must have agreed to be recorded.",
  { title: z.string().max(200).optional().describe("A name for the recording, if the user gave one.") });
register("stop_recording", "Stop and save the recording that is running in the Marker tab.", {});
register("get_recording",
  "Get the transcript and clips of the user's open or latest recording. Use when the user asks to turn a recording into an episode, then write a title, description and show notes from it and call save_episode_draft. Only use what the recording says.",
  {});
register("save_episode_draft",
  "Save an episode title, description and show notes for the user's open or latest recording. Write them from get_recording's result, in plain language, without inventing facts.",
  {
    title: z.string().min(1).max(200).describe("Episode title."),
    description: z.string().min(1).max(4000).describe("A short episode description, two to four sentences."),
    show_notes: z.string().min(1).max(20000).describe("Show notes with timestamps from the clips, one per line, as 'm:ss Topic'."),
  });

ensureBridge();
await server.connect(new StdioServerTransport());
