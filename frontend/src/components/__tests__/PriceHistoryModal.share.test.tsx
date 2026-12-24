import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PriceHistoryModal } from "../PriceHistoryModal";

function json(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function setNavigator(patch: Record<string, unknown>) {
  for (const [key, value] of Object.entries(patch)) {
    Object.defineProperty(navigator, key, { value, configurable: true, writable: true });
  }
}

async function renderModal(productId = "gmo:p-1") {
  render(
    <PriceHistoryModal productId={productId} onClose={() => {}} apiBaseUrl="https://api.test" apiKey="k" />
  );
  await screen.findByText("Precio de Ray-Ban Aviator");
  return screen.getByRole("button", { name: "Compartir este producto" });
}

describe("PriceHistoryModal share", () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    });
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/compare")) return Promise.resolve(json({ matches: [] }));
        return Promise.resolve(
          json({
            id: "gmo:p-1",
            store: "gmo",
            brand: "Ray-Ban",
            model_name: "Ray-Ban Aviator",
            category: "sol",
            url: "https://gmo.cl/p-1",
            current_price_normal: 129990,
            current_price_discount: 99990,
            current_in_stock: true,
            price_snapshots: [],
          })
        );
      })
    );
    window.history.replaceState(null, "", "/?tienda=ryk&q=aviator#buscar");
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    setNavigator({ share: undefined, canShare: undefined, clipboard: undefined });
    window.history.replaceState(null, "", "/");
  });

  it("shares a clean link to this product through the native share sheet", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    setNavigator({ share });
    fireEvent.click(await renderModal());

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    const payload = share.mock.calls[0][0];
    expect(payload.url).toBe(`${window.location.origin}/?producto=gmo%3Ap-1`);
    expect(payload.title).toBe("Precio de Ray-Ban Aviator");
    expect(payload.text).toContain("Ray-Ban Aviator");
    expect(screen.queryByText("Enlace copiado")).not.toBeInTheDocument();
  });

  it("confirms when the link was copied instead", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setNavigator({ clipboard: { writeText } });
    fireEvent.click(await renderModal());

    expect(await screen.findByText("Enlace copiado")).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/?producto=gmo%3Ap-1`);
  });

  it("tells the user when sharing is not possible", async () => {
    fireEvent.click(await renderModal());
    expect(await screen.findByText("No se pudo copiar el enlace")).toBeInTheDocument();
  });

  it("stays quiet when the user dismisses the share sheet", async () => {
    const share = vi.fn().mockRejectedValue(new DOMException("dismissed", "AbortError"));
    setNavigator({ share });
    fireEvent.click(await renderModal());

    await waitFor(() => expect(share).toHaveBeenCalled());
    expect(screen.queryByText("Enlace copiado")).not.toBeInTheDocument();
    expect(screen.queryByText("No se pudo copiar el enlace")).not.toBeInTheDocument();
  });

  it("announces the result in a polite live region", async () => {
    setNavigator({ clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    fireEvent.click(await renderModal());
    const status = await screen.findByText("Enlace copiado");
    expect(status.closest("[aria-live]")).toHaveAttribute("aria-live", "polite");
  });

  it("clears an old result when another product opens", async () => {
    setNavigator({ clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    const { rerender } = render(
      <PriceHistoryModal productId="gmo:p-1" onClose={() => {}} apiBaseUrl="https://api.test" apiKey="k" />
    );
    await screen.findByText("Precio de Ray-Ban Aviator");
    fireEvent.click(screen.getByRole("button", { name: "Compartir este producto" }));
    await screen.findByText("Enlace copiado");

    rerender(
      <PriceHistoryModal productId="gmo:p-2" onClose={() => {}} apiBaseUrl="https://api.test" apiKey="k" />
    );
    await waitFor(() => expect(screen.queryByText("Enlace copiado")).not.toBeInTheDocument());
  });

  it("drops a late share result once another product is open", async () => {
    let resolveCopy!: () => void;
    const writeText = vi.fn(() => new Promise<void>((r) => (resolveCopy = r)));
    setNavigator({ clipboard: { writeText } });
    const { rerender } = render(
      <PriceHistoryModal productId="gmo:p-1" onClose={() => {}} apiBaseUrl="https://api.test" apiKey="k" />
    );
    await screen.findByText("Precio de Ray-Ban Aviator");
    fireEvent.click(screen.getByRole("button", { name: "Compartir este producto" }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());

    rerender(
      <PriceHistoryModal productId="gmo:p-2" onClose={() => {}} apiBaseUrl="https://api.test" apiKey="k" />
    );
    resolveCopy();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Enlace copiado")).not.toBeInTheDocument();
  });
});
