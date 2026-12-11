import { describe, expect, it } from "vitest";
import { addDeviceLabel, deviceKindNoun, editDeviceTitle, unitTypeOf, unitTypePatch } from "./deviceKind";

describe("deviceKind labels", () => {
  it("names a Spark", () => {
    expect(deviceKindNoun("spark")).toBe("Spark");
    expect(addDeviceLabel("spark")).toBe("Add Spark");
    expect(editDeviceTitle("spark")).toBe("Edit Spark");
  });
  it("names a GPU host", () => {
    expect(deviceKindNoun("host")).toBe("GPU Host");
    expect(addDeviceLabel("host")).toBe("Add GPU Host");
    expect(editDeviceTitle("host")).toBe("Edit GPU Host");
  });
  it("names a Mac", () => {
    expect(deviceKindNoun("host", "darwin")).toBe("Mac");
    expect(addDeviceLabel("host", "darwin")).toBe("Add Mac");
    expect(editDeviceTitle("host", "darwin")).toBe("Edit Mac");
  });
  it("names a Raspberry Pi", () => {
    expect(deviceKindNoun("pi")).toBe("Raspberry Pi");
    expect(addDeviceLabel("pi")).toBe("Add Raspberry Pi");
    expect(editDeviceTitle("pi")).toBe("Edit Raspberry Pi");
  });
  it("treats an unset kind as a Spark", () => {
    expect(addDeviceLabel(undefined)).toBe("Add Spark");
  });
});

describe("unit type", () => {
  it("reads the type from kind and platform", () => {
    expect(unitTypeOf({})).toBe("spark");
    expect(unitTypeOf({ kind: "host" })).toBe("host");
    expect(unitTypeOf({ kind: "host", platform: "windows" })).toBe("windows");
    expect(unitTypeOf({ kind: "host", platform: "darwin" })).toBe("mac");
    expect(unitTypeOf({ kind: "pi", platform: "linux" })).toBe("pi");
  });

  it("a Mac is a remote host with the macOS platform", () => {
    expect(unitTypePatch("mac", {})).toEqual({ kind: "host", platform: "darwin", isLocal: false });
  });

  it("a Raspberry Pi is a remote Linux unit with no LLM/Comfy surface", () => {
    expect(unitTypePatch("pi", {})).toEqual({
      kind: "pi",
      platform: "linux",
      isLocal: false,
      role: "standalone",
      llmMonitoring: false,
      comfyMonitoring: false,
      llmPorts: [],
      cx7Ip: null,
    });
  });

  it("a Windows PC is a remote GPU host", () => {
    expect(unitTypePatch("windows", {})).toEqual({ kind: "host", platform: "windows", isLocal: false });
  });

  it("switching back to Spark or a Linux host clears the Windows and macOS platforms", () => {
    expect(unitTypePatch("spark", { platform: "windows" })).toEqual({ kind: "spark", platform: "linux" });
    expect(unitTypePatch("host", { platform: "windows" })).toEqual({ kind: "host", platform: "linux" });
    expect(unitTypePatch("host", { platform: "darwin" })).toEqual({ kind: "host", platform: "linux" });
    expect(unitTypePatch("spark", { platform: "darwin" })).toEqual({ kind: "spark", platform: "linux" });
  });
});
