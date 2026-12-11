/**
 * A Mac is not a Linux GPU host: the hardware summary says macOS, and the
 * Linux probe (nvidia-smi + /proc/cpuinfo + /proc/meminfo over SSH) is skipped
 * because a Mac has none of those.
 */
import assert from "node:assert/strict";
import test from "node:test";

import { SparkMonitor } from "../SparkMonitor.js";
import { SystemCollector } from "../../collectors/SystemCollector.js";

function unit(overrides = {}) {
  return {
    id: "unit",
    name: "Unit",
    kind: "host",
    platform: "linux",
    lanIp: "192.0.2.20",
    isLocal: false,
    role: "standalone",
    llmMonitoring: false,
    comfyMonitoring: false,
    llmPorts: [],
    ssh: { host: "192.0.2.20", user: "mac", auth: "key" },
    ...overrides,
  };
}

/** Let the constructor's fire-and-forget probe settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

test("a Mac is labelled macOS and never runs the Linux hardware probe", async () => {
  const original = SystemCollector.prototype.detectHardware;
  let probes = 0;
  SystemCollector.prototype.detectHardware = async () => {
    probes += 1;
    return { device: "Linux GPU host", gpuChip: "RTX 6000", cpuModel: "Xeon" };
  };
  try {
    const monitor = new SparkMonitor(unit({ platform: "darwin" }));
    await settle();
    assert.equal(probes, 0, "detectHardware must not run for macOS");
    const snapshot = monitor.snapshot();
    assert.equal(snapshot.hardware.device, "macOS host");
    assert.equal(snapshot.hardware.gpuChip, null);
    assert.equal(snapshot.hardware.cpuModel, null);
    monitor.stop();
  } finally {
    SystemCollector.prototype.detectHardware = original;
  }
});

test("a Linux host still detects its hardware once", async () => {
  const original = SystemCollector.prototype.detectHardware;
  let probes = 0;
  SystemCollector.prototype.detectHardware = async () => {
    probes += 1;
    return { device: "Linux GPU host", gpuChip: "RTX 6000" };
  };
  try {
    const monitor = new SparkMonitor(unit());
    await settle();
    assert.equal(probes, 1);
    const snapshot = monitor.snapshot();
    assert.equal(snapshot.hardware.device, "Linux GPU host");
    assert.equal(snapshot.hardware.gpuChip, "RTX 6000");
    monitor.stop();
  } finally {
    SystemCollector.prototype.detectHardware = original;
  }
});
