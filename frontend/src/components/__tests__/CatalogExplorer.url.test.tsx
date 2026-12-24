import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { CatalogExplorer } from "../CatalogExplorer";
import type { Product } from "../ProductCard";

const API_BASE = "https://api.test";

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: "gmo:p-1",
    store: "gmo",
    brand: "Ray-Ban",
    model_name: "Ray-Ban Aviator Classic",
    category: "sol",
    url: "https://example.com/p-1",
    current_price_normal: 129990,
    current_price_discount: 99990,
    current_in_stock: true,
    ...overrides,
  };
}

function json(body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

class MockIntersectionObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}

type FetchCall = { url: URL; init?: RequestInit };

function installFetch() {
  const calls: FetchCall[] = [];
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    if (url.pathname === "/api/products/search/semantic") {
      return Promise.resolve(json([makeProduct({ model_name: "Semantic Hit" })]));
    }
    const detail = url.pathname.match(/^\/api\/products\/([^/]+)$/);
    if (detail) {
      const id = decodeURIComponent(detail[1]);
      return Promise.resolve(
        json({ ...makeProduct({ id, model_name: `Detalle ${id}` }), price_snapshots: [] })
      );
    }
    if (url.pathname.endsWith("/compare")) {
      return Promise.resolve(json({ matches: [] }));
    }
    return Promise.resolve(json([makeProduct()], { "X-Total-Count": "1" }));
  });
  vi.stubGlobal("fetch", fetchMock);
  const catalogCalls = () => calls.filter((c) => c.url.pathname === "/api/products");
  return { calls, catalogCalls };
}

function setUrl(path: string) {
  window.history.replaceState(null, "", path);
}

/** The <dialog> stays mounted when closed, so check its open state. */
function isModalOpen(title: string): boolean {
  return Boolean(screen.queryByText(title)?.closest("dialog")?.hasAttribute("open"));
}

function renderCatalog() {
  return render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey="k" />);
}

describe("CatalogExplorer URL state", () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    });
    vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: vi.fn((query: string) => ({
        media: query,
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
      })),
    });
    window.scrollTo = vi.fn();
    setUrl("/");
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    setUrl("/");
  });

  it("loads with the filters from the URL in a single catalog request", async () => {
    setUrl("/?q=aviator&tienda=gmo&categoria=sol&oferta=disc-40&stock=1&orden=discount&marca=Ray-Ban");
    const { catalogCalls } = installFetch();
    renderCatalog();
    await screen.findByText("Ray-Ban Aviator Classic");

    expect(catalogCalls()).toHaveLength(1);
    const params = catalogCalls()[0].url.searchParams;
    expect(params.get("search")).toBe("aviator");
    expect(params.get("store")).toBe("gmo");
    expect(params.get("category")).toBe("sol");
    expect(params.get("deal")).toBe("disc-40");
    expect(params.get("in_stock")).toBe("true");
    expect(params.get("sort_by")).toBe("discount");
    expect(params.get("brand")).toBe("Ray-Ban");
    expect(screen.getByRole("textbox", { name: "Buscar en el catálogo" })).toHaveValue("aviator");
  });

  it("ignores invalid URL values and requests the default catalog", async () => {
    setUrl("/?tienda=falabella&orden=random&oferta=gratis&stock=yes");
    const { catalogCalls } = installFetch();
    renderCatalog();
    await screen.findByText("Ray-Ban Aviator Classic");

    const params = catalogCalls()[0].url.searchParams;
    expect(params.get("store")).toBeNull();
    expect(params.get("deal")).toBeNull();
    expect(params.get("in_stock")).toBeNull();
    expect(params.get("sort_by")).toBe("price-asc");
  });

  it("uses the semantic endpoint when the URL asks for it", async () => {
    setUrl("/?q=lentes%20para%20manejar&ia=1");
    const { calls } = installFetch();
    renderCatalog();
    await screen.findByText("Semantic Hit");

    const semantic = calls.find((c) => c.url.pathname === "/api/products/search/semantic");
    expect(JSON.parse(String(semantic?.init?.body)).query).toBe("lentes para manejar");
  });

  it("writes filter changes with replaceState, never adding history entries", async () => {
    installFetch();
    const push = vi.spyOn(window.history, "pushState");
    renderCatalog();
    await screen.findByText("Ray-Ban Aviator Classic");

    const quickRow = screen.getByRole("group", { name: "Filtros rápidos" });
    fireEvent.click(within(quickRow).getByRole("button", { name: "GMO" }));
    await waitFor(() => expect(window.location.search).toBe("?tienda=gmo"));
    expect(push).not.toHaveBeenCalled();
  });

  it("keeps a clean URL while everything is at its default", async () => {
    installFetch();
    renderCatalog();
    await screen.findByText("Ray-Ban Aviator Classic");
    expect(window.location.search).toBe("");
  });

  it("updates the URL only when a search is submitted, not while typing", async () => {
    installFetch();
    renderCatalog();
    await screen.findByText("Ray-Ban Aviator Classic");
    const input = screen.getByRole("textbox", { name: "Buscar en el catálogo" });

    fireEvent.change(input, { target: { value: "oakley" } });
    expect(window.location.search).toBe("");

    fireEvent.submit(input.closest("form")!);
    await waitFor(() => expect(window.location.search).toBe("?q=oakley"));
  });

  it("opening a product pushes ?producto= and Back closes the modal", async () => {
    installFetch();
    const push = vi.spyOn(window.history, "pushState");
    const replace = vi.spyOn(window.history, "replaceState");
    renderCatalog();
    await screen.findByText("Ray-Ban Aviator Classic");

    fireEvent.click(screen.getByRole("button", { name: /Ver historial de precios de Ray-Ban Aviator/ }));
    await screen.findByText("Precio de Detalle gmo:p-1");
    expect(isModalOpen("Precio de Detalle gmo:p-1")).toBe(true);
    expect(window.location.search).toBe("?producto=gmo%3Ap-1");
    // A NEW history entry, so the phone's Back button closes the modal.
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0][0]).toMatchObject({ catalogProduct: "gmo:p-1" });
    expect(replace.mock.calls.some(([, , url]) => String(url).includes("producto="))).toBe(false);

    // Browser Back: URL loses the product and the browser fires popstate.
    act(() => {
      window.history.replaceState(null, "", "/");
      window.dispatchEvent(new PopStateEvent("popstate", { state: null }));
    });
    await waitFor(() => expect(isModalOpen("Precio de Detalle gmo:p-1")).toBe(false));
  });

  it("closing a product it opened goes Back instead of leaving a duplicate entry", async () => {
    installFetch();
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    renderCatalog();
    await screen.findByText("Ray-Ban Aviator Classic");

    fireEvent.click(screen.getByRole("button", { name: /Ver historial de precios de Ray-Ban Aviator/ }));
    await screen.findByText("Precio de Detalle gmo:p-1");
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }));
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("opens the product from a shared link and closing it keeps the visitor on the page", async () => {
    setUrl("/?producto=karun%3A123");
    installFetch();
    const back = vi.spyOn(window.history, "back");
    renderCatalog();

    await screen.findByText("Precio de Detalle karun:123");
    expect(isModalOpen("Precio de Detalle karun:123")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }));

    await waitFor(() => expect(isModalOpen("Precio de Detalle karun:123")).toBe(false));
    // A visitor who arrived from WhatsApp must not be sent back out of the site.
    expect(back).not.toHaveBeenCalled();
    expect(window.location.search).toBe("");
  });

  it("ignores a malformed product id in the URL", async () => {
    setUrl("/?producto=..%2F..%2Fadmin");
    const { calls } = installFetch();
    renderCatalog();
    await screen.findByText("Ray-Ban Aviator Classic");

    expect(calls.some((c) => /\/api\/products\/[^/]+$/.test(c.url.pathname) && c.url.pathname !== "/api/products")).toBe(false);
    expect(screen.queryByRole("button", { name: "Cerrar" })).not.toBeInTheDocument();
  });

  it("keeps the filters in the URL while a product is open", async () => {
    setUrl("/?tienda=gmo");
    installFetch();
    renderCatalog();
    await screen.findByText("Ray-Ban Aviator Classic");

    fireEvent.click(screen.getByRole("button", { name: /Ver historial de precios de Ray-Ban Aviator/ }));
    await screen.findByText("Precio de Detalle gmo:p-1");
    expect(window.location.search).toBe("?tienda=gmo&producto=gmo%3Ap-1");
  });

  it("says '1 filtro activo' (singular) in every filter button", async () => {
    setUrl("/?tienda=gmo");
    installFetch();
    renderCatalog();
    await screen.findByText("Ray-Ban Aviator Classic");
    expect(screen.queryAllByText("1 filtros activos")).toHaveLength(0);
    expect(screen.getAllByText("1 filtro activo").length).toBeGreaterThanOrEqual(2);
  });
});
