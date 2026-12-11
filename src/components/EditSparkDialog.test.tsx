import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchSparks, setSparkPassword, testSpark, testSparkConfig, updateSpark } from "../api/client";
import type { SparkConfig } from "../api/types";
import { EditSparkDialog } from "./EditSparkDialog";
import { flush, render } from "../testing/render";

vi.mock("../api/client", () => ({
  deleteSpark: vi.fn(),
  fetchSparks: vi.fn(),
  setSparkPassword: vi.fn(),
  testSpark: vi.fn(),
  testSparkConfig: vi.fn(),
  updateSpark: vi.fn(),
  fetchGpuClock: vi.fn(() => Promise.resolve({ supported: false, reason: "test" })),
  setGpuClock: vi.fn(),
  resetGpuClock: vi.fn(),
}));

const spark: SparkConfig = {
  id: "lab",
  name: "Lab",
  lanIp: "192.168.1.50",
  isLocal: false,
  ssh: { host: "192.168.1.50", user: "zurih", auth: "key", port: 2200 },
};

/** A Mac as stored by an older build: a local record whose user fell back to root. */
const macSpark: SparkConfig = {
  id: "mac-mini",
  name: "Mac mini",
  kind: "host",
  platform: "darwin",
  lanIp: "192.0.2.20",
  isLocal: false,
  ssh: { host: "192.0.2.20", user: "root", auth: "key", port: 22 },
};

class MemoryWebSocket {
  static instances: MemoryWebSocket[] = [];
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readyState = 0;
  constructor(public url: string) {
    MemoryWebSocket.instances.push(this);
  }
  send() {}
  close() {
    this.readyState = 3;
    this.onclose?.(new CloseEvent("close"));
  }
}

describe("EditSparkDialog SSH port", () => {
  beforeEach(() => {
    vi.stubGlobal("WebSocket", MemoryWebSocket);
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { protocol: "http:", host: "localhost:5555" },
    });
    vi.mocked(fetchSparks).mockResolvedValue({ sparks: [spark] });
    vi.mocked(updateSpark).mockResolvedValue({ success: true, spark });
    vi.mocked(updateSpark).mockClear();
    vi.mocked(testSparkConfig).mockClear();
    vi.mocked(testSpark).mockClear();
    vi.mocked(setSparkPassword).mockClear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("shows the saved SSH port and saves a new one", async () => {
    render(<EditSparkDialog open sparkId="lab" onClose={() => {}} onSaved={() => {}} />);
    await flush();

    const port = document.getElementById("edit-spark-ssh-port") as HTMLInputElement;
    expect(port).not.toBeNull();
    expect(port.value).toBe("2200");

    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(port, "2222");
    act(() => port.dispatchEvent(new Event("input", { bubbles: true })));

    const save = Array.from(document.querySelectorAll("button")).find((button) => button.textContent === "Save");
    await act(async () => {
      save?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(updateSpark).toHaveBeenCalledWith(
      "lab",
      expect.objectContaining({
        ssh: expect.objectContaining({ user: "zurih", port: 2222 }),
      })
    );
  });

  it("refuses to save a blank SSH user for a Mac", async () => {
    vi.mocked(fetchSparks).mockResolvedValue({ sparks: [macSpark] });
    render(<EditSparkDialog open sparkId="mac-mini" onClose={() => {}} onSaved={() => {}} />);
    await flush();

    const user = Array.from(document.querySelectorAll("input")).find(
      (el) => (el as HTMLInputElement).value === "root"
    ) as HTMLInputElement | undefined;
    expect(user).toBeDefined();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(user, "  ");
    act(() => user?.dispatchEvent(new Event("input", { bubbles: true })));

    const save = Array.from(document.querySelectorAll("button")).find((button) => button.textContent === "Save");
    await act(async () => {
      save?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(updateSpark).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("SSH user is required for a Mac unit");
  });

  it("shows the SSH user for a remote Mac and flags an inherited root login", async () => {
    vi.mocked(fetchSparks).mockResolvedValue({ sparks: [macSpark] });
    render(<EditSparkDialog open sparkId="mac-mini" onClose={() => {}} onSaved={() => {}} />);
    await flush();

    // A local Mac record is repaired to remote, so the SSH fields are editable.
    expect(document.body.textContent).not.toContain("This host (local collectors");
    expect(document.body.textContent).toContain("SSH User (required)");
    expect(document.body.textContent).toContain("macOS disables root login");
  });

  it("does not test or save a password for a legacy Mac with no SSH user", async () => {
    const legacyMac: SparkConfig = {
      ...macSpark,
      id: "legacy-mac",
      ssh: { host: "192.0.2.20", user: "", auth: "pass", port: 22, hasPassword: false },
    };
    vi.mocked(fetchSparks).mockResolvedValue({ sparks: [legacyMac] });
    render(<EditSparkDialog open sparkId="legacy-mac" onClose={() => {}} onSaved={() => {}} />);
    await flush();

    const password = document.querySelector('input[type="password"]') as HTMLInputElement | null;
    expect(password).not.toBeNull();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(password, "s3cret");
    act(() => password?.dispatchEvent(new Event("input", { bubbles: true })));

    const testButton = Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent === "Test"
    );
    await act(async () => {
      testButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    // No secret is written and no probe (registered or ephemeral) is sent.
    expect(setSparkPassword).not.toHaveBeenCalled();
    expect(testSpark).not.toHaveBeenCalled();
    expect(testSparkConfig).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("SSH user is required for a Mac unit");
  });

  const changeInput = (input: HTMLInputElement | null | undefined, value: string) => {
    expect(input).toBeTruthy();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, value);
    act(() => input?.dispatchEvent(new Event("input", { bubbles: true })));
  };

  const clickButton = async (label: string) => {
    const button = Array.from(document.querySelectorAll("button")).find((el) => el.textContent === label);
    expect(button, label).toBeTruthy();
    await act(async () => {
      button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
  };

  const savedPatch = () => vi.mocked(updateSpark).mock.lastCall?.[1];

  it("moves the SSH host with the LAN IP while the two match", async () => {
    const mac: SparkConfig = {
      ...macSpark,
      lanIp: "192.0.2.20",
      ssh: { host: "192.0.2.20", user: "owner", auth: "key", port: 22 },
    };
    vi.mocked(fetchSparks).mockResolvedValue({ sparks: [mac] });
    render(<EditSparkDialog open sparkId="mac-mini" onClose={() => {}} onSaved={() => {}} />);
    await flush();

    changeInput(document.getElementById("edit-spark-lan-ip") as HTMLInputElement, "192.0.2.21");
    await clickButton("Save");

    const patch = savedPatch();
    expect(patch?.lanIp).toBe("192.0.2.21");
    expect(patch?.ssh?.host).toBe("192.0.2.21");
  });

  it("keeps a deliberate SSH host override when the LAN IP changes, and exposes the field", async () => {
    const mac: SparkConfig = {
      ...macSpark,
      lanIp: "192.0.2.20",
      ssh: { host: "10.9.9.9", user: "owner", auth: "key", port: 22 },
    };
    vi.mocked(fetchSparks).mockResolvedValue({ sparks: [mac] });
    render(<EditSparkDialog open sparkId="mac-mini" onClose={() => {}} onSaved={() => {}} />);
    await flush();

    const host = document.getElementById("edit-spark-ssh-host") as HTMLInputElement;
    expect(host.value).toBe("10.9.9.9");

    changeInput(document.getElementById("edit-spark-lan-ip") as HTMLInputElement, "192.0.2.21");
    await clickButton("Save");

    const patch = savedPatch();
    expect(patch?.lanIp).toBe("192.0.2.21");
    expect(patch?.ssh?.host).toBe("10.9.9.9");
  });

  it("keeps a changed target's password in the draft instead of storing it against the old target", async () => {
    const mac: SparkConfig = {
      ...macSpark,
      ssh: { host: "192.0.2.20", user: "old-owner", auth: "pass", port: 22, hasPassword: true },
    };
    vi.mocked(fetchSparks).mockResolvedValue({ sparks: [mac] });
    render(<EditSparkDialog open sparkId="mac-mini" onClose={() => {}} onSaved={() => {}} />);
    await flush();

    changeInput(
      Array.from(document.querySelectorAll("input")).find((el) => (el as HTMLInputElement).value === "old-owner"),
      "new-owner"
    );
    changeInput(document.querySelector('input[type="password"]'), "fixture-password");
    await clickButton("Test");

    expect(setSparkPassword).not.toHaveBeenCalled();
    expect(testSpark).not.toHaveBeenCalled();
    expect(testSparkConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        ssh: expect.objectContaining({ user: "new-owner", password: "fixture-password" }),
      })
    );
  });

  it("keeps the password in the draft when the SSH port changes", async () => {
    const mac: SparkConfig = {
      ...macSpark,
      ssh: { host: "192.0.2.20", user: "owner", auth: "pass", port: 22, hasPassword: true },
    };
    vi.mocked(fetchSparks).mockResolvedValue({ sparks: [mac] });
    render(<EditSparkDialog open sparkId="mac-mini" onClose={() => {}} onSaved={() => {}} />);
    await flush();

    changeInput(document.getElementById("edit-spark-ssh-port") as HTMLInputElement, "2222");
    changeInput(document.querySelector('input[type="password"]'), "fixture-port-password");
    await clickButton("Test");

    // The stored password belongs to host:22; it must not be saved again for
    // host:2222, and the ephemeral test carries it with the new port.
    expect(setSparkPassword).not.toHaveBeenCalled();
    expect(testSparkConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        ssh: expect.objectContaining({ port: 2222, password: "fixture-port-password" }),
      })
    );
  });

  it("still saves the password when the target did not change", async () => {
    const mac: SparkConfig = {
      ...macSpark,
      ssh: { host: "192.0.2.20", user: "owner", auth: "pass", port: 22, hasPassword: true },
    };
    vi.mocked(fetchSparks).mockResolvedValue({ sparks: [mac] });
    render(<EditSparkDialog open sparkId="mac-mini" onClose={() => {}} onSaved={() => {}} />);
    await flush();

    changeInput(document.querySelector('input[type="password"]'), "fixture-password");
    await clickButton("Test");

    expect(setSparkPassword).toHaveBeenCalledWith("mac-mini", "fixture-password");
    expect(testSpark).toHaveBeenCalledWith("mac-mini");
    expect(testSparkConfig).not.toHaveBeenCalled();
  });
});
