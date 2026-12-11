import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addSpark } from "../api/client";
import { AddSparkDialog } from "./AddSparkDialog";
import { render } from "../testing/render";

vi.mock("../api/client", () => ({
  addSpark: vi.fn(),
  testSparkConfig: vi.fn(),
}));

class MemoryWebSocket {
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readyState = 0;
  send() {}
  close() {}
}

const click = async (label: RegExp) => {
  const button = Array.from(document.querySelectorAll("button")).find((b) =>
    label.test(`${b.textContent ?? ""}|${b.getAttribute("aria-label") ?? ""}`)
  );
  expect(button, String(label)).toBeDefined();
  await act(async () => {
    button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
};

const setValue = (el: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(el, value);
  act(() => el.dispatchEvent(new Event("input", { bubbles: true })));
};

describe("AddSparkDialog for a Mac", () => {
  beforeEach(() => {
    vi.stubGlobal("WebSocket", MemoryWebSocket);
    Object.defineProperty(window, "location", { configurable: true, value: { protocol: "http:", host: "localhost:5555" } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("adds a macOS unit as a remote host over SSH with macmon", async () => {
    vi.mocked(addSpark).mockResolvedValue({ success: true, spark: {} as never });
    render(<AddSparkDialog open onClose={() => {}} onAdded={() => {}} />);

    const kind = document.getElementById("add-spark-kind") as HTMLSelectElement;
    // The dialog's default login exists for non-Mac units; choosing Mac drops it.
    expect((document.getElementById("add-spark-ssh-user") as HTMLInputElement).value).toBe("zurih");
    await act(async () => {
      kind.value = "mac";
      kind.dispatchEvent(new Event("change", { bubbles: true }));
    });

    // A Mac is remote-only and its metrics come from macmon, not NVIDIA tooling.
    expect(document.body.textContent).not.toContain("This host (local collectors");
    expect(document.body.textContent).toContain("macmon");
    expect(document.body.textContent).not.toContain("CX7 IP");

    // The login account is never inherited: blank by default, and Connect/Test/
    // Save stay blocked until the owner types the Mac's SSH user.
    const user = document.getElementById("add-spark-ssh-user") as HTMLInputElement;
    expect(user.value).toBe("");
    setValue(document.getElementById("add-spark-lan-ip") as HTMLInputElement, "192.0.2.20");
    const nextButton = () =>
      Array.from(document.querySelectorAll("button")).find((b) => /^Next: Role/.test(b.textContent ?? ""));
    const testButton = () =>
      Array.from(document.querySelectorAll("button")).find((b) => (b.textContent ?? "").trim() === "Test");
    expect(nextButton()?.disabled).toBe(true);
    expect(testButton()?.disabled).toBe(true);

    setValue(user, "mac");
    expect(nextButton()?.disabled).toBe(false);
    expect(testButton()?.disabled).toBe(false);
    await click(/^Next: Role/);
    setValue(document.getElementById("add-spark-name") as HTMLInputElement, "Mac mini");
    await click(/^Next: Services/);

    expect(Array.from(document.querySelectorAll("button")).map((b) => b.textContent)).toContain("Add Mac");
    await click(/^Add Mac/);

    expect(addSpark).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "mac-mini",
        name: "Mac mini",
        kind: "host",
        platform: "darwin",
        isLocal: false,
        lanIp: "192.0.2.20",
        ssh: expect.objectContaining({ host: "192.0.2.20", user: "mac" }),
      })
    );
  });
});
