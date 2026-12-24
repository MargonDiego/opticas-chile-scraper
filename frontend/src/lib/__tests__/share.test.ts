import { afterEach, describe, expect, it, vi } from "vitest";
import { shareLink } from "../share";

const payload = { title: "Precio de Aviator", text: "Mira este precio", url: "https://x.cl/?producto=gmo%3Ap-1" };

function setNavigator(patch: Record<string, unknown>) {
  for (const [key, value] of Object.entries(patch)) {
    Object.defineProperty(navigator, key, { value, configurable: true, writable: true });
  }
}

afterEach(() => {
  setNavigator({ share: undefined, canShare: undefined, clipboard: undefined });
  vi.restoreAllMocks();
});

describe("shareLink", () => {
  it("uses the native share sheet when available", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn();
    setNavigator({ share, clipboard: { writeText } });

    await expect(shareLink(payload)).resolves.toBe("shared");
    expect(share).toHaveBeenCalledWith(payload);
    expect(writeText).not.toHaveBeenCalled();
  });

  it("reports cancelled and does NOT copy when the user dismisses the sheet", async () => {
    const share = vi.fn().mockRejectedValue(new DOMException("dismissed", "AbortError"));
    const writeText = vi.fn();
    setNavigator({ share, clipboard: { writeText } });

    await expect(shareLink(payload)).resolves.toBe("cancelled");
    expect(writeText).not.toHaveBeenCalled();
  });

  it("falls back to the clipboard when native share fails for another reason", async () => {
    const share = vi.fn().mockRejectedValue(new DOMException("blocked", "NotAllowedError"));
    const writeText = vi.fn().mockResolvedValue(undefined);
    setNavigator({ share, clipboard: { writeText } });

    await expect(shareLink(payload)).resolves.toBe("copied");
    expect(writeText).toHaveBeenCalledWith(payload.url);
  });

  it("skips native share when canShare rejects the payload", async () => {
    const share = vi.fn();
    const writeText = vi.fn().mockResolvedValue(undefined);
    setNavigator({ share, canShare: () => false, clipboard: { writeText } });

    await expect(shareLink(payload)).resolves.toBe("copied");
    expect(share).not.toHaveBeenCalled();
  });

  it("copies the link when there is no native share", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setNavigator({ clipboard: { writeText } });

    await expect(shareLink(payload)).resolves.toBe("copied");
    expect(writeText).toHaveBeenCalledWith(payload.url);
  });

  it("reports failed when the clipboard rejects", async () => {
    setNavigator({ clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
    await expect(shareLink(payload)).resolves.toBe("failed");
  });

  it("reports failed when neither API exists", async () => {
    await expect(shareLink(payload)).resolves.toBe("failed");
  });

  it("reports failed when share throws synchronously", async () => {
    setNavigator({
      share: () => {
        throw new TypeError("not a user gesture");
      },
    });
    await expect(shareLink(payload)).resolves.toBe("failed");
  });
});
