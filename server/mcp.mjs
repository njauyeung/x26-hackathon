// MCP server (stdio). Each tool is forwarded to the local bridge.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const BRIDGE = `http://127.0.0.1:${process.env.MARKER_PORT || 4317}`;
const server = new McpServer({ name: "marker", version: "0.1.0" });

async function forward(tool, args) {
  const reply = (text, isError = false) => ({ content: [{ type: "text", text }], isError });
  let res;
  try {
    res = await fetch(`${BRIDGE}/api/command`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tool, args }),
      signal: AbortSignal.timeout(7000),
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
  "Save the part of the podcast that just played. Use when the user says to save that or keep this moment.",
  {
    seconds: z.number().int().min(5).max(300).optional().describe("Seconds to keep before the current position. Defaults to 45."),
    note: z.string().max(2000).optional().describe("Why the moment mattered, in the user's words."),
  });
register("rewind",
  "Move the podcast back. Use when the user asks to rewind or go back. Does not work for Spotify episodes.",
  { seconds: z.number().int().min(1).max(600).optional().describe("Seconds to go back. Defaults to 30.") });
register("add_note",
  "Add the user's note or next step to the latest saved moment. Saves a moment first if there is none.",
  {
    text: z.string().min(1).max(2000).describe("The user's own words."),
    field: z.enum(["note", "next"]).optional().describe("'next' for a next step, otherwise 'note'."),
  });
register("list_moments", "List what the user has saved from the open episode.", {});

await server.connect(new StdioServerTransport());
