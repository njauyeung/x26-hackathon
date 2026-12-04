// Local bridge: serves the web app, passes tool calls to the open Marker tab,
// and offers the same tools as a small REST API on this computer.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";

const PORT = Number(process.env.MARKER_PORT || 4317);
const WEB = new URL("../web/", import.meta.url);
const FILES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/index.html": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/styles.css": ["styles.css", "text/css; charset=utf-8"],
};
export const TOOLS = ["save_moment", "rewind", "skip_forward", "add_note", "list_moments", "pause_episode", "resume_episode",
  "play_podcast", "find_podcasts", "list_episodes",
  "start_recording", "stop_recording", "get_recording", "save_episode_draft"];
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
// The public MRKR site may connect to receive VoiceOS commands. It can't send commands itself.
const SITES = new Set(["https://njauyeung.github.io", ...(process.env.MARKER_SITES || "").split(",").filter(Boolean)]);
const SITE_PATHS = new Set(["/events", "/api/result", "/api/fetch"]);
const WAIT_MS = 15000; // starting a recording can wait on the microphone prompt

let player = null;            // the most recently connected tab
const players = new Set();
const pending = new Map();    // command id -> function that takes the result

const send = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json", ...(res.cors || {}) });
  res.end(JSON.stringify(body));
};

async function readJson(req, max = 2_000_000) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > max) throw new Error("Body too large");
  }
  return raw ? JSON.parse(raw) : {};
}

// Sends one tool call to the open tab and waits for its answer.
async function run(tool, args) {
  if (!TOOLS.includes(tool)) return [400, { error: "Unknown tool" }];
  if (args === null || typeof args !== "object" || Array.isArray(args)) return [400, { error: "Arguments must be a JSON object" }];
  if (!player) return [409, { error: `No Marker tab is open. Open http://127.0.0.1:${PORT} and try again.` }];
  const id = randomUUID();
  const result = await new Promise((resolve) => {
    const timer = setTimeout(() => { pending.delete(id); resolve(null); }, WAIT_MS);
    pending.set(id, (value) => { clearTimeout(timer); pending.delete(id); resolve(value); });
    player.write(`data: ${JSON.stringify({ id, tool, args })}\n\n`);
  });
  return result
    ? [200, result]
    : [504, { error: "The Marker tab didn't answer. Check it before trying again." }];
}

createServer(async (req, res) => {
  // Block other websites: check the Host header (DNS rebinding) and any Origin.
  if (!HOSTS.has(req.headers.host)) return send(res, 403, { error: "Bad host" });
  const origin = req.headers.origin, path = req.url.split("?")[0];
  if (origin && origin !== `http://${req.headers.host}`) {
    if (!SITES.has(origin) || !SITE_PATHS.has(path)) return send(res, 403, { error: "Bad origin" });
    res.cors = { "Access-Control-Allow-Origin": origin, "Vary": "Origin" };
    if (req.method === "OPTIONS") {
      res.writeHead(204, { ...res.cors, "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Allow-Private-Network": "true", "Access-Control-Max-Age": "600" });
      return res.end();
    }
  }
  if (req.method === "POST" && !String(req.headers["content-type"]).startsWith("application/json"))
    return send(res, 415, { error: "Send JSON" });

  try {
    if (req.method === "GET" && FILES[path]) {
      const [file, type] = FILES[path];
      res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" });
      return res.end(await readFile(new URL(file, WEB)));
    }
    if (req.method === "GET" && path === "/events") {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", ...(res.cors || {}) });
      res.write(": connected\n\n");
      players.add(res);
      player = res;
      req.on("close", () => {
        players.delete(res);
        if (player === res) player = [...players].at(-1) ?? null;
      });
      return;
    }
    if (req.method === "POST" && path === "/api/result") {
      const { id, result } = await readJson(req);
      pending.get(id)?.(result);
      return send(res, 200, { ok: true });
    }
    // Used by server/mcp.mjs.
    if (req.method === "POST" && path === "/api/command") {
      const { tool, args = {} } = await readJson(req, 100_000);
      return send(res, ...(await run(tool, args)));
    }
    // Reads a public https file for the page, such as a show's feed or transcript, when that site blocks browsers.
    if (req.method === "POST" && path === "/api/fetch") {
      const { url } = await readJson(req, 10_000);
      let u;
      try { u = new URL(url); } catch { return send(res, 400, { error: "Bad URL" }); }
      if (u.protocol !== "https:" || u.hostname === "localhost" || /^[\d.]+$|:/.test(u.hostname))
        return send(res, 400, { error: "Only public https addresses" });
      const r = await fetch(u, { signal: AbortSignal.timeout(10000), headers: { "User-Agent": "MRKR/0.2 (podcast notes prototype)" } });
      const text = await r.text();
      if (!r.ok) return send(res, 502, { error: `The site answered ${r.status}` });
      if (text.length > 10_000_000) return send(res, 413, { error: "File too large" });
      return send(res, 200, { text });
    }
    // REST API: GET /api/v1/tools, POST /api/v1/tools/<name> with a JSON object of arguments.
    if (req.method === "GET" && path === "/api/v1/tools")
      return send(res, 200, { tools: TOOLS, docs: "docs/api.md", playerOpen: !!player });
    const m = path.match(/^\/api\/v1\/tools\/([a-z_]+)$/);
    if (req.method === "POST" && m) return send(res, ...(await run(m[1], await readJson(req, 100_000))));
    send(res, 404, { error: "Not found" });
  } catch (err) {
    send(res, 400, { error: err.message });
  }
}).listen(PORT, "127.0.0.1", () => console.log(`Marker is at http://127.0.0.1:${PORT}`));
