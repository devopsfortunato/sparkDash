import { test } from "node:test";
import assert from "node:assert/strict";
import { allowOpenRemote, authenticate, configuredToken, requireRemoteAuth } from "../../auth.js";
import { createRateLimiter, validateSparkTarget } from "../../validate.js";

test("loopback bind does not require a remote token", () => {
  assert.equal(requireRemoteAuth("127.0.0.1"), false);
  assert.equal(requireRemoteAuth("0.0.0.0"), true);
});

test("open remote bind is on by default and off when SPARKDASH_ALLOW_OPEN_REMOTE=0", () => {
  const previous = process.env.SPARKDASH_ALLOW_OPEN_REMOTE;
  try {
    delete process.env.SPARKDASH_ALLOW_OPEN_REMOTE;
    assert.equal(allowOpenRemote(), true);
    process.env.SPARKDASH_ALLOW_OPEN_REMOTE = "1";
    assert.equal(allowOpenRemote(), true);
    process.env.SPARKDASH_ALLOW_OPEN_REMOTE = "0";
    assert.equal(allowOpenRemote(), false);
  } finally {
    if (previous == null) delete process.env.SPARKDASH_ALLOW_OPEN_REMOTE;
    else process.env.SPARKDASH_ALLOW_OPEN_REMOTE = previous;
  }
});

test("bearer authentication rejects a wrong token", () => {
  const previous = process.env.SPARKDASH_TOKEN;
  process.env.SPARKDASH_TOKEN = "secret-token";
  try {
    assert.equal(configuredToken(), "secret-token");
    const denied = authenticate({ headers: { authorization: "Bearer no" }, query: {} });
    assert.equal(denied.ok, false);
    const allowed = authenticate({ headers: { authorization: "Bearer secret-token" }, query: {} });
    assert.equal(allowed.ok, true);
  } finally {
    if (previous == null) delete process.env.SPARKDASH_TOKEN;
    else process.env.SPARKDASH_TOKEN = previous;
  }
});

test("local units may omit LAN IP while remote units still require a host", () => {
  assert.equal(validateSparkTarget({ isLocal: true }), null);
  assert.match(validateSparkTarget({ isLocal: false }), /lanIp or ssh.host/);
  assert.equal(validateSparkTarget({ lanIp: "192.168.1.20" }), null);
});

test("SSH port is optional and must be an integer from 1 to 65535", () => {
  assert.equal(validateSparkTarget({ lanIp: "192.168.1.20", ssh: { port: 2222 } }), null);
  assert.equal(validateSparkTarget({ lanIp: "192.168.1.20", ssh: { port: "2200" } }), null);
  assert.equal(validateSparkTarget({ lanIp: "192.168.1.20", ssh: { port: "" } }), null);
  assert.match(
    validateSparkTarget({ lanIp: "192.168.1.20", ssh: { port: 0 } }),
    /SSH port/
  );
  assert.match(
    validateSparkTarget({ lanIp: "192.168.1.20", ssh: { port: 65536 } }),
    /SSH port/
  );
  assert.match(
    validateSparkTarget({ lanIp: "192.168.1.20", ssh: { port: "22abc" } }),
    /SSH port/
  );
});

test("local units get the same SSH user check as remote ones", () => {
  assert.match(validateSparkTarget({ isLocal: true, ssh: { user: "a;b" } }), /Invalid SSH user/);
});

test("Mac units are remote-only and need an explicit SSH user", () => {
  const mac = { platform: "darwin", lanIp: "192.168.1.20", ssh: { host: "192.168.1.20", user: "mac" } };
  assert.equal(validateSparkTarget(mac), null);
  // A Mac never runs the local collectors (they read /proc).
  assert.match(validateSparkTarget({ ...mac, isLocal: true }), /remote-only/);
  // No inherited name and no root fallback: the login account must be given.
  assert.match(validateSparkTarget({ ...mac, ssh: { host: "192.168.1.20" } }), /SSH user is required/);
  assert.match(validateSparkTarget({ ...mac, ssh: { host: "192.168.1.20", user: "  " } }), /Invalid SSH user/);
  // Other platforms keep their previous behaviour (blank user is still allowed).
  assert.equal(validateSparkTarget({ lanIp: "192.168.1.20", ssh: { host: "192.168.1.20" } }), null);
});

test("rate limiter expires stale keys instead of growing forever", () => {
  const allow = createRateLimiter(2, 20);
  assert.equal(allow("a"), true);
  assert.equal(allow("a"), true);
  assert.equal(allow("a"), false);
  const started = Date.now();
  while (Date.now() - started < 30) { /* wait out the window */ }
  assert.equal(allow("a"), true);
});

test("llmHost validates for remote and hostless local Sparks", () => {
  for (const base of [{ lanIp: "spark-head" }, { isLocal: true }]) {
    assert.equal(validateSparkTarget({ ...base, llmHost: "192.168.0.64" }), null);
    assert.equal(validateSparkTarget({ ...base, llmHost: " 192.168.0.64 " }), null);
    assert.equal(validateSparkTarget({ ...base, llmHost: " " }), null);
    assert.equal(validateSparkTarget({ ...base, llmHost: null }), null);
    assert.equal(validateSparkTarget({ ...base, llmHost: "" }), null);
    for (const llmHost of ["169.254.169.254", "http://bad", "bad;host", 123]) {
      assert.match(validateSparkTarget({ ...base, llmHost }), /llmHost/);
    }
  }
});
