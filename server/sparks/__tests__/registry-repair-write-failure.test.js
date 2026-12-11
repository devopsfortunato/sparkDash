/**
 * The load-time Mac repair rewrites sparks.json. If that write fails (read-only
 * or full config volume), the registry must keep the fleet it just normalized —
 * a failed persistence must never look like a corrupt file and clear it.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sparkdash-registry-repair-"));
process.env.SPARKS_JSON_PATH = path.join(tmp, "sparks.json");
process.env.SPARKS_SECRETS_PATH = path.join(tmp, "sparks-secrets.json");
process.env.SECRETS_KEY_PATH = path.join(tmp, ".secrets-key");

const { SparkRegistry } = await import("../SparkRegistry.js");

const stored = {
  sparks: [
    { id: "ordinary", name: "ordinary", kind: "spark", isLocal: true, lanIp: "127.0.0.1" },
    {
      id: "legacy",
      name: "legacy",
      kind: "host",
      platform: "darwin",
      isLocal: true,
      lanIp: "192.0.2.20",
      ssh: { host: "192.0.2.20", user: "mac", auth: "key", port: 22 },
    },
  ],
};

test("a failed repair write keeps the normalized fleet loaded", (t) => {
  fs.writeFileSync(process.env.SPARKS_JSON_PATH, JSON.stringify(stored));

  // Simulate a read-only config volume exactly as the atomic write sees it.
  const rename = fs.renameSync;
  fs.renameSync = (source, destination) => {
    if (destination === process.env.SPARKS_JSON_PATH) {
      throw Object.assign(new Error("simulated read-only config"), { code: "EROFS" });
    }
    return rename(source, destination);
  };

  const logs = [];
  const errorLog = console.error;
  const warnLog = console.warn;
  console.error = (...args) => logs.push(args.join(" "));
  console.warn = (...args) => logs.push(args.join(" "));
  t.after(() => {
    fs.renameSync = rename;
    console.error = errorLog;
    console.warn = warnLog;
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const registry = new SparkRegistry();

  assert.deepEqual(registry.sparkIds, ["ordinary", "legacy"], "the fleet is kept in memory");
  assert.equal(registry.getSpark("legacy").isLocal, false, "the Mac stays repaired for this run");
  assert.equal(registry.getSpark("legacy").platform, "darwin");
  assert.equal(registry.getSpark("ordinary").isLocal, true, "other units are unchanged");
  assert.ok(
    logs.some((line) => /in-memory fleet kept/.test(line)),
    "the failed rewrite is logged, not treated as a load failure"
  );
});
