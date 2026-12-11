import test from "node:test";
import assert from "node:assert/strict";
import { SparkRegistry } from "../SparkRegistry.js";

const normalize = (config) => Object.create(SparkRegistry.prototype)._normalizeConfig(config);

test("a Mac normalizes to a remote host with platform darwin", () => {
  const spark = normalize({
    id: "mac-mini",
    name: "Mac mini",
    kind: "host",
    platform: "darwin",
    lanIp: "192.0.2.20",
    isLocal: true,
    role: "standalone",
    ssh: { host: "192.0.2.20", user: "mac" },
  });
  assert.equal(spark.kind, "host");
  assert.equal(spark.platform, "darwin");
  // Local collectors read /proc: a Mac record is always polled over SSH.
  assert.equal(spark.isLocal, false);
  assert.equal(spark.ssh.user, "mac");
  assert.equal(spark.ssh.host, "192.0.2.20");
});

test("a Mac without an SSH user keeps it blank instead of falling back to root", () => {
  const spark = normalize({ id: "mac-mini", kind: "host", platform: "darwin", ssh: { host: "192.0.2.20" } });
  assert.equal(spark.ssh.user, "");
  // Other platforms keep the existing root default.
  assert.equal(normalize({ id: "linux", kind: "host", ssh: { host: "10.0.0.3" } }).ssh.user, "root");
  assert.equal(normalize({ id: "spark", kind: "spark", ssh: { host: "10.0.0.4" } }).ssh.user, "root");
});

test("platform darwin alone makes the record a host, not a Spark", () => {
  const spark = normalize({ id: "studio", platform: "darwin", ssh: { host: "192.0.2.21", user: "mac" } });
  assert.equal(spark.kind, "host");
  assert.equal(spark.platform, "darwin");
});
