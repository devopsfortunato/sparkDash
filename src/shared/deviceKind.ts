import type { SparkConfig } from "../api/types";

/**
 * Short noun for a unit kind, matching the "Spark/GPU Host" wording used elsewhere.
 * A macOS host is its own noun because `kind` stores it as a `host` with `platform: "darwin"`.
 */
export function deviceKindNoun(
  kind: SparkConfig["kind"],
  platform?: SparkConfig["platform"]
): "Spark" | "GPU Host" | "Mac" | "Raspberry Pi" {
  if (kind === "pi") return "Raspberry Pi";
  if (platform === "darwin") return "Mac";
  return kind === "host" ? "GPU Host" : "Spark";
}

/** The choices in the Unit type select. */
export type UnitType = "spark" | "host" | "mac" | "pi" | "windows";

export const UNIT_TYPE_OPTIONS: { value: UnitType; label: string }[] = [
  { value: "spark", label: "NVIDIA DGX Spark" },
  { value: "host", label: "Dedicated GPU host (Linux, nvidia-smi, not a Spark)" },
  { value: "mac", label: "Mac (macOS, SSH, macmon)" },
  { value: "pi", label: "Raspberry Pi (Linux, SSH, no GPU)" },
  { value: "windows", label: "Windows PC (NVIDIA GPU or AMD Strix Halo)" },
];

export function unitTypeOf(config: Pick<SparkConfig, "kind" | "platform">): UnitType {
  if (config.platform === "windows") return "windows";
  if (config.kind === "pi") return "pi";
  if (config.platform === "darwin") return "mac";
  return config.kind === "host" ? "host" : "spark";
}

/** Config fields to set when the Unit type select changes. */
export function unitTypePatch(type: UnitType, current: Pick<SparkConfig, "platform">): Partial<SparkConfig> {
  if (type === "windows") return { kind: "host", platform: "windows", isLocal: false };
  if (type === "pi") {
    return {
      kind: "pi",
      platform: "linux",
      isLocal: false,
      role: "standalone",
      llmMonitoring: false,
      comfyMonitoring: false,
      llmPorts: [],
      cx7Ip: null,
    };
  }
  // A Mac keeps the host model but is always reached over SSH: sparkDash's
  // local collectors read /proc, which macOS does not have.
  if (type === "mac") return { kind: "host", platform: "darwin", isLocal: false };
  // macOS is its own option now, so Spark and Linux host are plain Linux.
  return { kind: type, platform: "linux" };
}

/** Label for the final "add" button in the Add dialog. */
export function addDeviceLabel(kind: SparkConfig["kind"], platform?: SparkConfig["platform"]): string {
  return `Add ${deviceKindNoun(kind, platform)}`;
}

/** Title for the Edit dialog. */
export function editDeviceTitle(kind: SparkConfig["kind"], platform?: SparkConfig["platform"]): string {
  return `Edit ${deviceKindNoun(kind, platform)}`;
}
