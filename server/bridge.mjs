// Local bridge: serves the web app and passes tool calls to the open player.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";

const PORT = Number(process.env.MARKER_PORT || 4317);
const PAGE = new URL("../web/index.html", import.meta.url);
const TOOLS = new Set(["save_moment", "rewind", "add_note", "list_moments"]);
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);

let player = null;            // the most recently connected tab
const players = new Set();
const pending = new Map();    // command id -> function that takes the result

const send = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 100_000) throw new Error("Body too large");
  }
  return JSON.parse(raw);
}

createServer(async (req, res) => {
  // Block other websites: check the Host header (DNS rebinding) and any Origin.
  if (!HOSTS.has(req.headers.host)) return send(res, 403, { error: "Bad host" });
  const origin = req.headers.origin;
  if (origin && origin !== `http://${req.headers.host}`) return send(res, 403, { error: "Bad origin" });
  if (req.method === "POST" && !String(req.headers["content-type"]).startsWith("application/json"))
    return send(res, 415, { error: "Send JSON" });

  try {
    if (req.method === "GET" && req.url === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(await readFile(PAGE));
    }
    if (req.method === "GET" && req.url === "/events") {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
      res.write(": connected\n\n");
      players.add(res);
      player = res;
      req.on("close", () => {
        players.delete(res);
        if (player === res) player = [...players].at(-1) ?? null;
      });
      return;
    }
    if (req.method === "POST" && req.url === "/api/command") {
      const { tool, args = {} } = await readJson(req);
      if (!TOOLS.has(tool)) return send(res, 400, { error: "Unknown tool" });
      if (!player) return send(res, 409, { error: `No player is open. Open http://127.0.0.1:${PORT} and try again.` });
      const id = randomUUID();
      const result = await new Promise((resolve) => {
        const timer = setTimeout(() => { pending.delete(id); resolve(null); }, 5000);
        pending.set(id, (value) => { clearTimeout(timer); pending.delete(id); resolve(value); });
        player.write(`data: ${JSON.stringify({ id, tool, args })}\n\n`);
      });
      return result
        ? send(res, 200, result)
        : send(res, 504, { error: "The player didn't answer. Check the Marker tab before trying again." });
    }
    if (req.method === "POST" && req.url === "/api/result") {
      const { id, result } = await readJson(req);
      pending.get(id)?.(result);
      return send(res, 200, { ok: true });
    }
    send(res, 404, { error: "Not found" });
  } catch (err) {
    send(res, 400, { error: err.message });
  }
}).listen(PORT, "127.0.0.1", () => console.log(`Marker is at http://127.0.0.1:${PORT}`));
