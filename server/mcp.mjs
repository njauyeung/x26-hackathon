// MCP server (stdio). Each tool is forwarded to the local bridge.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const BRIDGE = `http://127.0.0.1:${process.env.MARKER_PORT || 4317}`;
const server = new McpServer({ name: "mrkr", version: "0.2.0" });

async function forward(tool, args) {
  const reply = (text, isError = false) => ({ content: [{ type: "text", text }], isError });
  let res;
  try {
    res = await fetch(`${BRIDGE}/api/command`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tool, args }),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    return reply("Can't reach Marker. Start it with: npm start", true);
  }
  const body = await res.json();
  if (!res.ok) return reply(body.error, true);
  return reply([body.message, ...(body.items ?? [])].join("\n"));
}

const register = (name, description, inputSchema) =>
  server.registerTool(name, { description, inputSchema }, (args) => forward(name, args));

register("save_moment",
  "Save the last 30 seconds of the podcast as a timestamped moment and pause the player, or clip the last part of a live recording. Use when the user presses the voice key to save that, clip that or keep this moment. Put the user's comment in note if they gave one.",
  {
    seconds: z.number().int().min(5).max(300).optional().describe("Seconds to keep before the current position. Defaults to 30."),
    note: z.string().max(2000).optional().describe("Why the moment mattered, in the user's words."),
  });
register("rewind",
  "Move the podcast back. Use when the user asks to rewind or go back.",
  { seconds: z.number().int().min(1).max(600).optional().describe("Seconds to go back. Defaults to 30.") });
register("add_note",
  "Add the user's note or next step to the latest saved moment. Saves a moment first if there is none.",
  {
    text: z.string().min(1).max(2000).describe("The user's own words."),
    field: z.enum(["note", "next"]).optional().describe("'next' for a next step, otherwise 'note'."),
  });
register("list_moments", "List what the user has saved from the open episode, or the clips in a live recording.", {});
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

await server.connect(new StdioServerTransport());
