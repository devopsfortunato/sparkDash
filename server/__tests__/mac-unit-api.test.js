/**
 * A Mac (kind host, platform darwin) is tracked like any other unit: the same
 * registry record, the same list/status path, persisted in sparks.json. It is
 * remote-only and needs an explicit SSH user; a stored local Mac record is
 * repaired to remote on load so Edit can surface the SSH fields.
 */
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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

/** Start an isolated server over `tmp`; returns { base, env }. */
async function startServer(t, tmp) {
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
  return { base, env };
}

const macRecord = {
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
};

test("a Mac unit is added, listed and persisted with platform darwin", async (t) => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "sparkdash-mac-api-"));
  t.after(() => rm(tmp, { recursive: true, force: true }));
  const { base, env } = await startServer(t, tmp);

  const created = await fetch(`${base}/api/sparks`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(macRecord),
  });
  assert.equal(created.status, 200);
  const body = await created.json();
  assert.equal(body.spark.id, "mac-mini");
  assert.equal(body.spark.kind, "host");
  assert.equal(body.spark.platform, "darwin");
  assert.equal(body.spark.isLocal, false);
  assert.equal(body.spark.ssh.user, "mac");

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

test("Mac records are remote-only and require an explicit SSH user", async (t) => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "sparkdash-mac-guard-"));
  t.after(() => rm(tmp, { recursive: true, force: true }));
  const { base } = await startServer(t, tmp);

  const local = await fetch(`${base}/api/sparks`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...macRecord, id: "local-mac", isLocal: true }),
  });
  assert.equal(local.status, 400);
  assert.match((await local.json()).error, /remote-only/i);

  const noUser = await fetch(`${base}/api/sparks`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...macRecord, id: "no-user", ssh: { host: "192.0.2.20", auth: "key" } }),
  });
  assert.equal(noUser.status, 400);
  assert.match((await noUser.json()).error, /SSH user is required/i);

  // Same rules through PATCH: a stored Mac cannot be flipped to local mode, and
  // clearing its user is refused rather than falling back to root.
  const created = await fetch(`${base}/api/sparks`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(macRecord),
  });
  assert.equal(created.status, 200);

  const toLocal = await fetch(`${base}/api/sparks/mac-mini`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ isLocal: true }),
  });
  assert.equal(toLocal.status, 400);
  assert.match((await toLocal.json()).error, /remote-only/i);

  const blankUser = await fetch(`${base}/api/sparks/mac-mini`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ssh: { user: "" } }),
  });
  assert.equal(blankUser.status, 400);
  assert.match((await blankUser.json()).error, /SSH user is required/i);

  // An explicit null is applied by the registry, so it must be validated too.
  const nullUser = await fetch(`${base}/api/sparks/mac-mini`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ssh: { user: null } }),
  });
  assert.equal(nullUser.status, 400);
  assert.match((await nullUser.json()).error, /SSH user is required/i);

  // Every rejected patch left the stored login untouched.
  const saved = await fetch(`${base}/api/sparks`);
  const savedMac = (await saved.json()).sparks.find((s) => s.id === "mac-mini");
  assert.equal(savedMac.ssh.user, "mac");
});

test("a registered test refuses a legacy Mac with no SSH user", async (t) => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "sparkdash-mac-legacy-test-"));
  t.after(() => rm(tmp, { recursive: true, force: true }));
  const env = isolatedConfigEnv(tmp);
  await writeFile(
    env.SPARKS_JSON_PATH,
    JSON.stringify({
      sparks: [
        {
          ...macRecord,
          id: "legacy-mac",
          name: "Legacy Mac",
          ssh: { host: "192.0.2.20", auth: "key", port: 22 },
        },
      ],
    })
  );
  const { base } = await startServer(t, tmp);

  const res = await fetch(`${base}/api/sparks/legacy-mac/test`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ssh: { password: "s3cret" } }),
  });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /SSH user is required/i);

  // The refused test did not persist the password it was handed.
  const list = await fetch(`${base}/api/sparks`);
  const listed = (await list.json()).sparks.find((s) => s.id === "legacy-mac");
  assert.equal(listed.ssh.hasPassword, undefined);
});

test("a PATCH that changes the SSH port drops the old password unless it brings a replacement", async (t) => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "sparkdash-mac-port-"));
  t.after(() => rm(tmp, { recursive: true, force: true }));
  const { base } = await startServer(t, tmp);

  const created = await fetch(`${base}/api/sparks`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      ...macRecord,
      ssh: { ...macRecord.ssh, auth: "pass", password: "fixture-stored-password" },
    }),
  });
  assert.equal(created.status, 200);
  assert.equal((await created.json()).spark.ssh.hasPassword, true);

  // New port, no new secret: the one from port 22 must not follow it.
  const moved = await fetch(`${base}/api/sparks/mac-mini`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ssh: { port: 2222 } }),
  });
  assert.equal(moved.status, 200);
  const movedBody = await moved.json();
  assert.equal(movedBody.spark.ssh.port, 2222);
  assert.equal(movedBody.spark.ssh.hasPassword, false);

  // Same Save supplies the replacement: it belongs to the new port.
  const replaced = await fetch(`${base}/api/sparks/mac-mini`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ssh: { port: 2200, password: "fixture-port-2200-password" } }),
  });
  assert.equal(replaced.status, 200);
  const replacedBody = await replaced.json();
  assert.equal(replacedBody.spark.ssh.port, 2200);
  assert.equal(replacedBody.spark.ssh.hasPassword, true);
});

test("a stored local Mac record is repaired to remote on load", async (t) => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "sparkdash-mac-repair-"));
  t.after(() => rm(tmp, { recursive: true, force: true }));
  const env = isolatedConfigEnv(tmp);
  await writeFile(
    env.SPARKS_JSON_PATH,
    JSON.stringify({
      sparks: [{ ...macRecord, isLocal: true }],
    })
  );
  const { base } = await startServer(t, tmp);

  const list = await fetch(`${base}/api/sparks`);
  const listed = (await list.json()).sparks.find((s) => s.id === "mac-mini");
  assert.ok(listed);
  assert.equal(listed.isLocal, false, "the local flag is cleared so the Mac is polled over SSH");

  const persisted = JSON.parse(await readFile(env.SPARKS_JSON_PATH, "utf8"));
  assert.equal(persisted.sparks[0].isLocal, false, "the repair is written back to sparks.json");
});
