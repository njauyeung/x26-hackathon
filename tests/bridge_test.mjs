// End to end: MCP client -> server/mcp.mjs -> bridge -> player in a headless browser.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import http from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const PORT = "4399";
const env = { ...process.env, MARKER_PORT: PORT, MARKER_NO_OPEN: "1" };
const bridge = spawn("node", ["server/bridge.mjs"], { env, stdio: ["ignore", "pipe", "inherit"] });
await new Promise((r) => bridge.stdout.once("data", r));

const client = new Client({ name: "test", version: "0" });
await client.connect(new StdioClientTransport({ command: "node", args: ["server/mcp.mjs"], env }));
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  return { text: r.content[0].text, isError: !!r.isError };
};
let page;
try {
  // Tool names and inputs match the manifest.
  const manifest = JSON.parse(readFileSync("voiceos.integration.json", "utf8"));
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), manifest.tools.map((t) => t.name).sort());
  for (const t of manifest.tools) {
    const live = tools.find((x) => x.name === t.name).inputSchema;
    assert.deepEqual(Object.keys(live.properties ?? {}).sort(), Object.keys(t.inputSchema.properties).sort(), t.name);
    assert.deepEqual(live.required ?? [], t.inputSchema.required ?? [], t.name);
  }

  const none = await call("list_moments");
  assert.ok(none.isError && none.text.includes("No Marker tab is open"));

  // Requests from other websites are refused.
  const status = (headers) => new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: PORT, path: "/api/command", method: "POST", headers }, (res) => { res.resume(); resolve(res.statusCode); });
    req.on("error", reject);
    req.end(JSON.stringify({ tool: "list_moments" }));
  });
  assert.equal(await status({ "Content-Type": "application/json", Origin: "https://example.com" }), 403);
  assert.equal(await status({ "Content-Type": "application/json", Host: "evil.example" }), 403);
  assert.equal(await status({ "Content-Type": "text/plain" }), 415);

  // A real page, driven by a small Python helper so the repo needs one browser library.
  page = spawn("python3", ["tests/open_player.py", `http://127.0.0.1:${PORT}`], { env, stdio: ["pipe", "pipe", "inherit"] });
  await new Promise((resolve, reject) => { page.stdout.once("data", resolve); page.once("exit", () => reject(new Error("Player failed to open"))); });

  assert.match((await call("save_moment", { note: "voice note" })).text, /Saved 2:40 to 3:10/);
  assert.match((await call("add_note", { text: "try Friday" })).text, /Note added/);
  assert.match((await call("rewind", { seconds: 30 })).text, /Moved back to 2:40/);
  const list = (await call("list_moments")).text;
  assert.match(list, /2 saved/);
  assert.match(list, /voice note/);

  // Recording tools answer sensibly when there's nothing recorded.
  assert.match((await call("get_recording")).text, /no recordings yet/);
  assert.match((await call("stop_recording")).text, /Nothing is recording/);
  assert.match((await call("start_recording")).text, /agreed to be recorded/);

  // REST API: same tools over HTTP.
  const rest = (path, body) => new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: PORT, path, method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : {} }, (res) => {
      let raw = ""; res.on("data", (c) => (raw += c)); res.on("end", () => resolve([res.statusCode, JSON.parse(raw)]));
    });
    req.on("error", reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
  const [s1, listed] = await rest("/api/v1/tools");
  assert.equal(s1, 200);
  assert.deepEqual([...listed.tools].sort(), manifest.tools.map((t) => t.name).sort());
  const [s2, saved] = await rest("/api/v1/tools/add_note", { text: "from the API" });
  assert.equal(s2, 200);
  assert.match(saved.message, /from the API/);
  assert.equal((await rest("/api/v1/tools/delete_everything", {}))[0], 400);
  assert.equal((await rest("/api/v1/tools/add_note", [1, 2]))[0], 400);

  // The public site may connect for events and results, but can't send commands.
  const raw = (method, path, headers, body) => new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: PORT, path, method, headers }, (res) => { res.destroy(); resolve(res); });
    req.on("error", (e) => (e.code === "ECONNRESET" ? null : reject(e)));
    req.end(body);
  });
  const site = "https://njauyeung.github.io";
  const pre = await raw("OPTIONS", "/api/result", { Origin: site, "Access-Control-Request-Method": "POST", "Access-Control-Request-Private-Network": "true" });
  assert.equal(pre.statusCode, 204);
  assert.equal(pre.headers["access-control-allow-origin"], site);
  assert.equal(pre.headers["access-control-allow-private-network"], "true");
  assert.equal((await raw("GET", "/events", { Origin: site })).headers["access-control-allow-origin"], site);
  assert.equal((await raw("POST", "/api/command", { Origin: site, "Content-Type": "application/json" }, "{}")).statusCode, 403);
  assert.equal((await raw("POST", "/api/v1/tools/pause_episode", { Origin: site, "Content-Type": "application/json" }, "{}")).statusCode, 403);
  assert.equal((await raw("GET", "/events", { Origin: "https://evil.example" })).statusCode, 403);

  // The feed fetcher only reads public https addresses.
  for (const url of ["http://example.com/feed", "https://localhost/x", "https://127.0.0.1/x", "https://[::1]/x", "file:///etc/passwd", "nope"])
    assert.equal((await rest("/api/fetch", { url }))[0], 400, url);

  // VoiceOS starts only the MCP server: it starts the bridge itself, and a page on the
  // public site (here a stand-in origin) connects to it on the default port.
  const SITE = "https://mrkr.test";
  const env2 = { ...process.env, MARKER_NO_OPEN: "1", MARKER_SITES: SITE };   // default port 4317
  const client2 = new Client({ name: "test2", version: "0" });
  await client2.connect(new StdioClientTransport({ command: "node", args: ["server/mcp.mjs"], env: env2 }));
  try {
    const first = await client2.callTool({ name: "list_moments", arguments: {} });
    assert.match(first.content[0].text, /No Marker tab is open/);   // bridge started, no tab yet
    const sitePage = spawn("python3", ["tests/open_site.py", SITE], { env: env2, stdio: ["pipe", "pipe", "inherit"] });
    try {
      await new Promise((resolve, reject) => { sitePage.stdout.once("data", resolve); sitePage.once("exit", () => reject(new Error("Site page failed to connect"))); });
      const r = await client2.callTool({ name: "save_moment", arguments: { note: "from VoiceOS" } });
      assert.match(r.content[0].text, /Saved 2:40 to 3:10/);
    } finally { sitePage.stdin.end(); }
  } finally {
    await client2.close();
    spawnSync("pkill", ["-f", "server/bridge.mjs"]);
  }
  console.log("Bridge test passed");
} finally {
  page?.stdin.end();
  await client.close();
  bridge.kill();
}
