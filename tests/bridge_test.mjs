// End to end: MCP client -> server/mcp.mjs -> bridge -> player in a headless browser.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import http from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const PORT = "4399";
const env = { ...process.env, MARKER_PORT: PORT };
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
  assert.ok(none.isError && none.text.includes("No player is open"));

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

  assert.match((await call("save_moment", { note: "voice note" })).text, /Saved 2:25 to 3:10/);
  assert.match((await call("add_note", { text: "try Friday", field: "next" })).text, /Next step added/);
  assert.match((await call("rewind", { seconds: 30 })).text, /Moved back to 2:40/);
  const list = (await call("list_moments")).text;
  assert.match(list, /2 saved/);
  assert.match(list, /voice note/);
  console.log("Bridge test passed");
} finally {
  page?.stdin.end();
  await client.close();
  bridge.kill();
}
