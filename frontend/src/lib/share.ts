export type ShareResult = "shared" | "copied" | "cancelled" | "failed";

export interface SharePayload {
  title: string;
  text: string;
  url: string;
}

async function copyToClipboard(url: string): Promise<ShareResult> {
  try {
    if (!navigator.clipboard?.writeText) return "failed";
    await navigator.clipboard.writeText(url);
    return "copied";
  } catch {
    return "failed";
  }
}

/**
 * Open the native share sheet (WhatsApp, Messages... on phones) and fall back
 * to copying the link. A dismissed share sheet is a choice, not a failure, so
 * it does not trigger the clipboard fallback.
 */
export async function shareLink(payload: SharePayload): Promise<ShareResult> {
  const canUseNative =
    typeof navigator.share === "function" &&
    (typeof navigator.canShare !== "function" || navigator.canShare(payload));

  if (canUseNative) {
    try {
      await navigator.share(payload);
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
    }
  }

  return copyToClipboard(payload.url);
}
