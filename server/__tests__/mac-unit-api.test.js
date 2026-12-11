/**
 * A Mac (kind host, platform darwin) is tracked like any other unit: the same
 * registry record, the same list/status path, persisted in sparks.json.
 */
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import test from "node:test";
import { isolatedConfigEnv } from "./isolatedEnv.js";

async function freePort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function waitForServer(base, child) {
  for (let i = 0; i < 100; i++) {
    if (child.exitCode != null) throw new Error("server exited during startup");
    try {
      const res = await fetch(`${base}/api/sparks`);
      if (res.ok) return;
    } catch {
      /* not listening yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("server did not start");
}

test("a Mac unit is added, listed and persisted with platform darwin", async (t) => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "sparkdash-mac-api-"));
  t.after(() => rm(tmp, { recursive: true, force: true }));
  const env = isolatedConfigEnv(tmp);
  const port = await freePort();
  const child = spawn(process.execPath, ["server/index.js"], {
    cwd: path.resolve(import.meta.dirname, "../.."),
    env: { ...process.env, ...env, BIND_HOST: "127.0.0.1", PORT: String(port), SPARKDASH_TOKEN: "" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => child.kill("SIGTERM"));
  const base = `http://127.0.0.1:${port}`;
  await waitForServer(base, child);

  const created = await fetch(`${base}/api/sparks`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      id: "mac-mini",
      name: "Mac mini",
      kind: "host",
      platform: "darwin",
      lanIp: "192.0.2.20",
      isLocal: false,
      role: "standalone",
      llmMonitoring: false,
      comfyMonitoring: false,
      ssh: { host: "192.0.2.20", user: "mac", auth: "key", port: 22 },
    }),
  });
  assert.equal(created.status, 200);
  const body = await created.json();
  assert.equal(body.spark.id, "mac-mini");
  assert.equal(body.spark.kind, "host");
  assert.equal(body.spark.platform, "darwin");
  assert.equal(body.spark.isLocal, false);

  const list = await fetch(`${base}/api/sparks`);
  assert.equal(list.status, 200);
  const listed = (await list.json()).sparks.find((s) => s.id === "mac-mini");
  assert.ok(listed, "the Mac unit is listed by /api/sparks");
  assert.equal(listed.platform, "darwin");
  assert.equal(listed.ssh.host, "192.0.2.20");

  const persisted = JSON.parse(await readFile(env.SPARKS_JSON_PATH, "utf8"));
  const record = persisted.sparks.find((s) => s.id === "mac-mini");
  assert.ok(record, "the Mac unit is persisted in sparks.json");
  assert.equal(record.platform, "darwin");
  assert.equal(record.kind, "host");
  assert.equal(record.ssh.password, undefined);
});
