import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { CatalogExplorer } from "../CatalogExplorer";
import { Dialog } from "../ui/dialog";
import { createScrollLockController, lockScroll } from "@/lib/scroll-lock";
import type { Product } from "../ProductCard";

const API_BASE = "https://api.test";
const API_KEY = "test-key";

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: overrides.id ?? "p-1",
    store: overrides.store ?? "gmo",
    brand: overrides.brand ?? "Ray-Ban",
    model_name: overrides.model_name ?? "Ray-Ban Aviator Classic",
    category: overrides.category ?? "sol",
    url: overrides.url ?? "https://example.com/p-1",
    current_price_normal: overrides.current_price_normal ?? 129990,
    current_price_discount: overrides.current_price_discount ?? 99990,
    current_in_stock: overrides.current_in_stock ?? true,
    ...overrides,
  };
}

function jsonResponse(
  body: unknown,
  init: { status?: number; headers?: Record<string, string> } = {}
) {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: {
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface ObservedEntry {
  element: Element;
  callback: IntersectionObserverCallback;
}

let observedEntries: ObservedEntry[] = [];
let lastIntersectionCallback: IntersectionObserverCallback | null = null;

class MockIntersectionObserver {
  private callback: IntersectionObserverCallback;
  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
    lastIntersectionCallback = callback;
  }
  observe = vi.fn((element: Element) => {
    observedEntries.push({ element, callback: this.callback });
  });
  unobserve = vi.fn();
  disconnect = vi.fn();
}

function triggerIntersection(element: Element, isIntersecting: boolean) {
  const match = observedEntries.filter((entry) => entry.element === element).at(-1);
  if (!match) {
    throw new Error(`No IntersectionObserver registered for element: ${element.tagName}`);
  }
  match.callback(
    [{ target: element, isIntersecting } as IntersectionObserverEntry],
    {} as IntersectionObserver
  );
}

function setupMatchMedia(
  initialMatches = false,
  options: { reducedMotion?: boolean } = {}
) {
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  let matches = initialMatches;

  const createMql = (query: string) => {
    const isReducedMotion = query.includes("prefers-reduced-motion");
    return {
      media: query,
      get matches() {
        return isReducedMotion ? Boolean(options.reducedMotion) : matches;
      },
      onchange: null,
      addEventListener: vi.fn((type: string, cb: (event: MediaQueryListEvent) => void) => {
        if (type === "change" && !isReducedMotion) listeners.add(cb);
      }),
      removeEventListener: vi.fn((type: string, cb: (event: MediaQueryListEvent) => void) => {
        if (type === "change" && !isReducedMotion) listeners.delete(cb);
      }),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    };
  };

  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => createMql(query)),
  });

  return {
    setMatches(next: boolean) {
      matches = next;
      const event = { matches: next, media: "(min-width: 1024px)" } as MediaQueryListEvent;
      for (const listener of listeners) listener(event);
    },
  };
}

describe("CatalogExplorer", () => {
  beforeEach(() => {
    observedEntries = [];
    lastIntersectionCallback = null;
    // jsdom does not implement showModal/close on HTMLDialogElement or IntersectionObserver.
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    });
    vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
    Object.defineProperty(window, "innerHeight", { writable: true, configurable: true, value: 800 });
    Object.defineProperty(window, "scrollY", { writable: true, configurable: true, value: 0 });
    window.scrollTo = vi.fn();
    setupMatchMedia(false);
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
    // The catalog mirrors its filters in the URL and reads them on mount, so a
    // filter clicked in one test must not leak into the next one.
    window.history.replaceState(null, "", "/");
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("S2: hides the quick filter row from lg up so desktop filters do not render twice", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse([makeProduct()], { headers: { "X-Total-Count": "1" } })
      )
    );

    render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Ray-Ban Aviator Classic");

    const quickRow = screen.getByRole("group", { name: "Filtros rápidos" });
    expect(quickRow.className.split(/\s+/)).toContain("lg:hidden");
  });

  it("S3: clearing the search input with the X button refetches without the search query", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.searchParams.get("search") === "Aviator") {
        return Promise.resolve(
          jsonResponse([makeProduct({ id: "p-aviator", model_name: "Aviator Search Hit" })], {
            headers: { "X-Total-Count": "1" },
          })
        );
      }
      return Promise.resolve(
        jsonResponse([makeProduct({ id: "p-all", model_name: "Default Catalog Item" })], {
          headers: { "X-Total-Count": "1" },
        })
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Default Catalog Item");

    const searchInput = screen.getByRole("textbox", { name: "Buscar en el catálogo" });
    fireEvent.change(searchInput, { target: { value: "Aviator" } });
    fireEvent.submit(searchInput.closest("form")!);

    await screen.findByText("Aviator Search Hit");
    expect(screen.queryByText("Default Catalog Item")).not.toBeInTheDocument();

    // Switch category while searching so the cleared query key is not cached,
    // proving the X button actually triggers a refetch without `search`.
    fireEvent.click(screen.getByRole("button", { name: "Lentes de sol" }));
    await waitFor(() => {
      const url = new URL(String(fetchMock.mock.calls.at(-1)![0]));
      expect(url.searchParams.get("category")).toBe("sol");
      expect(url.searchParams.get("search")).toBe("Aviator");
    });

    const callsBeforeClear = fetchMock.mock.calls.length;
    const clearBtn = screen.getByRole("button", { name: "Limpiar campo de búsqueda" });
    fireEvent.click(clearBtn);

    await waitFor(() => {
      expect(fetchMock.mock.calls.length).toBeGreaterThan(callsBeforeClear);
    });

    const lastUrl = new URL(String(fetchMock.mock.calls.at(-1)![0]));
    expect(lastUrl.searchParams.get("search")).toBeNull();
    expect(lastUrl.searchParams.get("category")).toBe("sol");
    await screen.findByText("Default Catalog Item");
  });

  it("S4: shows a reset button in the empty-results state and preserves category and sort when resetting", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.searchParams.get("store") === "gmo") {
        return Promise.resolve(jsonResponse([], { headers: { "X-Total-Count": "0" } }));
      }
      return Promise.resolve(
        jsonResponse([makeProduct({ id: "p-recovered", model_name: "Recovered Sunglasses" })], {
          headers: { "X-Total-Count": "1" },
        })
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Recovered Sunglasses");

    // Set category and sort (must survive reset).
    fireEvent.click(screen.getByRole("button", { name: "Lentes de sol" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Ordenar resultados" }), {
      target: { value: "discount" },
    });

    // Apply store filter that returns empty results.
    const quickRow = screen.getByRole("group", { name: "Filtros rápidos" });
    fireEvent.click(within(quickRow).getByRole("button", { name: "GMO" }));

    await screen.findByText("No se encontraron productos coincidentes");

    // Empty state itself must offer the reset CTA (not only the hidden sidebar).
    const emptyHeading = screen.getByText("No se encontraron productos coincidentes");
    const emptyCard = emptyHeading.parentElement!;
    const resetBtn = within(emptyCard).getByRole("button", { name: "Restablecer filtros" });
    fireEvent.click(resetBtn);

    await screen.findByText("Recovered Sunglasses");

    const lastUrl = new URL(String(fetchMock.mock.calls.at(-1)![0]));
    expect(lastUrl.searchParams.get("category")).toBe("sol");
    expect(lastUrl.searchParams.get("sort_by")).toBe("discount");
    expect(lastUrl.searchParams.get("store")).toBeNull();
    expect(lastUrl.searchParams.get("brand")).toBeNull();
    expect(lastUrl.searchParams.get("deal")).toBeNull();
    expect(lastUrl.searchParams.get("in_stock")).toBeNull();
    expect(lastUrl.searchParams.get("search")).toBeNull();
  });

  it("S5: gives mobile in-stock toggle, sort select, and quick-filter chips at least 44px height classes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse([makeProduct()], { headers: { "X-Total-Count": "1" } })
      )
    );

    render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Ray-Ban Aviator Classic");

    const stockBtn = screen.getByRole("button", { name: "En stock" });
    const stockClasses = stockBtn.className.split(/\s+/);
    expect(stockClasses).not.toContain("h-9");
    expect(stockClasses.some((c) => c === "h-11" || c === "min-h-11")).toBe(true);

    const sortSelect = screen.getByRole("combobox", { name: "Ordenar resultados" });
    const sortClasses = sortSelect.className.split(/\s+/);
    expect(sortClasses).not.toContain("h-9");
    expect(sortClasses.some((c) => c === "h-11" || c === "min-h-11")).toBe(true);

    const quickRow = screen.getByRole("group", { name: "Filtros rápidos" });
    for (const chip of within(quickRow).getAllByRole("button")) {
      const classes = chip.className.split(/\s+/);
      expect(classes.some((c) => c === "h-11" || c === "min-h-11")).toBe(true);
    }
  });

  it("S6: gives quick-filter chips the shared keyboard focus ring classes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse([makeProduct()], { headers: { "X-Total-Count": "1" } })
      )
    );

    render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Ray-Ban Aviator Classic");

    const quickRow = screen.getByRole("group", { name: "Filtros rápidos" });
    const chips = within(quickRow).getAllByRole("button");
    expect(chips.length).toBeGreaterThan(0);

    for (const chip of chips) {
      const classes = chip.className.split(/\s+/);
      expect(classes).toContain("focus-visible:outline-none");
      expect(classes).toContain("focus-visible:ring-2");
      expect(classes).toContain("focus-visible:ring-ring");
    }
  });

  it("S7/S16: locks html scroll only (never body) when the filter bottom sheet opens and restores it on close", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse([makeProduct()], { headers: { "X-Total-Count": "1" } })
      )
    );

    document.documentElement.style.overflow = "auto";
    document.body.style.overflow = "scroll";

    render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Ray-Ban Aviator Classic");

    fireEvent.click(screen.getByRole("button", { name: "Filtros" }));
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(document.body.style.overflow).toBe("scroll");

    fireEvent.click(screen.getByRole("button", { name: "Cerrar filtros" }));
    expect(document.documentElement.style.overflow).toBe("auto");
    expect(document.body.style.overflow).toBe("scroll");
  });

  it("S8: shows a loading label in the sheet footer button instead of a stale count while fetching", async () => {
    const pendingFilter = deferred<Response>();
    let callCount = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(() => {
        callCount += 1;
        if (callCount === 1) {
          return Promise.resolve(
            jsonResponse([makeProduct()], { headers: { "X-Total-Count": "42" } })
          );
        }
        return pendingFilter.promise;
      })
    );

    render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Ray-Ban Aviator Classic");

    fireEvent.click(screen.getByRole("button", { name: "Filtros" }));
    const dialog = document.getElementById("panel-filtros")!;
    expect(within(dialog).getByRole("button", { name: /Ver 42 resultados/i })).toBeInTheDocument();

    // Trigger a refetch inside the sheet and leave it in flight.
    fireEvent.click(within(dialog).getByRole("button", { name: "GMO" }));

    expect(within(dialog).queryByText(/Ver 42 resultados/i)).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: /Actualizando|Cargando/i })
    ).toBeInTheDocument();

    await act(async () => {
      pendingFilter.resolve(
        jsonResponse([makeProduct({ id: "p-gmo", model_name: "GMO Frame" })], {
          headers: { "X-Total-Count": "7" },
        })
      );
    });

    await waitFor(() => {
      expect(within(dialog).getByRole("button", { name: /Ver 7 resultados/i })).toBeInTheDocument();
    });
  });

  it("S9: closes the filter bottom sheet when viewport grows to >=1024px", async () => {
    const media = setupMatchMedia(false);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse([makeProduct()], { headers: { "X-Total-Count": "1" } })
      )
    );

    render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Ray-Ban Aviator Classic");

    const openBtn = screen.getByRole("button", { name: "Filtros" });
    fireEvent.click(openBtn);

    const dialog = document.getElementById("panel-filtros") as HTMLDialogElement;
    expect(dialog.open).toBe(true);
    expect(openBtn).toHaveAttribute("aria-expanded", "true");

    act(() => {
      media.setMatches(true);
    });

    expect(dialog.open).toBe(false);
    expect(openBtn).toHaveAttribute("aria-expanded", "false");
  });

  it("S10: shows error state on API 500 and refetches when Reintentar is clicked", async () => {
    let attempt = 0;
    const fetchMock = vi.fn(() => {
      attempt += 1;
      if (attempt === 1) {
        return Promise.resolve(jsonResponse({ detail: "boom" }, { status: 500 }));
      }
      return Promise.resolve(
        jsonResponse([makeProduct({ id: "p-ok", model_name: "Recovered After 500" })], {
          headers: { "X-Total-Count": "1" },
        })
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(() => {});

    render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);

    await screen.findByText("No pudimos cargar el catálogo");
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));

    await screen.findByText("Recovered After 500");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("S10: aborts a slow earlier response so it never overwrites a newer result", async () => {
    const firstDeferred = deferred<Response>();
    let firstSignal: AbortSignal | undefined;

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.searchParams.get("store") === "gmo") {
        return Promise.resolve(
          jsonResponse([makeProduct({ id: "p-new", model_name: "Fresh GMO Product" })], {
            headers: { "X-Total-Count": "1" },
          })
        );
      }
      firstSignal = init?.signal as AbortSignal | undefined;
      return firstDeferred.promise;
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);

    const quickRow = screen.getByRole("group", { name: "Filtros rápidos" });
    fireEvent.click(within(quickRow).getByRole("button", { name: "GMO" }));

    await screen.findByText("Fresh GMO Product");
    expect(firstSignal?.aborted).toBe(true);

    await act(async () => {
      firstDeferred.resolve(
        jsonResponse([makeProduct({ id: "p-stale", model_name: "Stale Slow Product" })], {
          headers: { "X-Total-Count": "1" },
        })
      );
    });

    expect(screen.getByText("Fresh GMO Product")).toBeInTheDocument();
    expect(screen.queryByText("Stale Slow Product")).not.toBeInTheDocument();
  });

  it("S10: keeps already-loaded products when Load More fails with a network error", async () => {
    let callCount = 0;
    const fetchMock = vi.fn(() => {
      callCount += 1;
      if (callCount === 1) {
        return Promise.resolve(
          jsonResponse([makeProduct({ id: "p-1", model_name: "Loaded First Page Item" })], {
            headers: { "X-Total-Count": "40" },
          })
        );
      }
      return Promise.reject(new TypeError("Network error"));
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(() => {});

    render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Loaded First Page Item");

    fireEvent.click(screen.getByRole("button", { name: /Cargar más/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    expect(screen.getByText("Loaded First Page Item")).toBeInTheDocument();
    expect(screen.queryByText("No pudimos cargar el catálogo")).not.toBeInTheDocument();
  });

  it("A: stops IntersectionObserver auto-retry after append failure and retries only on button click", async () => {
    let callCount = 0;
    const fetchMock = vi.fn(() => {
      callCount += 1;
      if (callCount === 1) {
        return Promise.resolve(
          jsonResponse([makeProduct({ id: "p-1", model_name: "Loaded First Page Item" })], {
            headers: { "X-Total-Count": "40" },
          })
        );
      }
      if (callCount === 2) {
        return Promise.reject(new TypeError("Network error on append"));
      }
      return Promise.resolve(
        jsonResponse([makeProduct({ id: "p-2", model_name: "Second Page Item" })], {
          headers: { "X-Total-Count": "40" },
        })
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(() => {});

    render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Loaded First Page Item");

    fireEvent.click(screen.getByRole("button", { name: /Cargar más/i }));

    const retryBtn = await screen.findByRole("button", { name: /Reintentar cargar más/i });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Triggering intersection again must NOT auto-retry while appendFailed is true.
    act(() => {
      lastIntersectionCallback?.(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver
      );
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Explicit click on retry button refetches the next page.
    fireEvent.click(retryBtn);
    await screen.findByText("Second Page Item");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("B: anchors the filter bottom sheet dialog to the bottom with top-auto", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse([makeProduct()], { headers: { "X-Total-Count": "1" } })
      )
    );

    render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Ray-Ban Aviator Classic");

    const dialog = document.getElementById("panel-filtros")!;
    expect(dialog.className.split(/\s+/)).toContain("top-auto");
  });

  it("C: pluralizes active filter count in the sheet footer button", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          jsonResponse([makeProduct()], { headers: { "X-Total-Count": "5" } })
        )
      )
    );

    render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Ray-Ban Aviator Classic");

    fireEvent.click(screen.getByRole("button", { name: "Filtros" }));
    const dialog = document.getElementById("panel-filtros")!;

    fireEvent.click(within(dialog).getByRole("button", { name: "GMO" }));
    await waitFor(() => {
      expect(within(dialog).getByRole("button", { name: /Ver 5 resultados \(1 filtro\)/i })).toBeInTheDocument();
    });
    expect(within(dialog).queryByText(/\(1 filtros\)/i)).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "-40%" }));
    await waitFor(() => {
      expect(within(dialog).getByRole("button", { name: /Ver 5 resultados \(2 filtros\)/i })).toBeInTheDocument();
    });
  });

  it("D: ProductCard price-history button exposes a 44px hit area via pseudo-element without changing its 28px visual circle", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse([makeProduct({ model_name: "Test Frame" })], {
          headers: { "X-Total-Count": "1" },
        })
      )
    );

    render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Test Frame");

    const historyBtn = screen.getByRole("button", {
      name: "Ver historial de precios de Test Frame",
    });
    const classes = historyBtn.className.split(/\s+/);
    expect(classes).toContain("h-7");
    expect(classes).toContain("w-7");
    expect(classes).toContain("after:absolute");
    expect(classes).toContain("after:-inset-2");
    expect(classes).toContain("after:content-['']");
  });

  it("S11: hides the compact mobile filter bar while search is visible and shows it when search leaves view", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse([makeProduct()], { headers: { "X-Total-Count": "25" } })
      )
    );

    render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Ray-Ban Aviator Classic");

    const searchSection = screen.getByRole("region", { name: "Buscar en el catálogo" });
    expect(screen.queryByRole("region", { name: "Filtros rápidos fijos" })).not.toBeInTheDocument();

    // Search section scrolls out of view.
    act(() => {
      triggerIntersection(searchSection, false);
    });

    const compactBar = screen.getByRole("region", { name: "Filtros rápidos fijos" });
    const barClasses = compactBar.className.split(/\s+/);
    expect(barClasses).toContain("lg:hidden");
    expect(barClasses).toContain("z-30");
    expect(barClasses).toContain("fixed");

    expect(within(compactBar).getByText(/25/)).toBeInTheDocument();

    // Opens the same bottom sheet.
    fireEvent.click(within(compactBar).getByRole("button", { name: /Filtros/i }));
    const dialog = document.getElementById("panel-filtros") as HTMLDialogElement;
    expect(dialog.open).toBe(true);

    // Close sheet and verify search button scrolls to top and focuses search input.
    fireEvent.click(screen.getByRole("button", { name: "Cerrar filtros" }));
    const searchInput = screen.getByRole("textbox", { name: "Buscar en el catálogo" });
    const focusSpy = vi.spyOn(searchInput, "focus");
    fireEvent.click(within(compactBar).getByRole("button", { name: /Ir al buscador|Buscar/i }));
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });

    // Search section returns to view -> compact bar disappears.
    act(() => {
      triggerIntersection(searchSection, true);
    });
    expect(screen.queryByRole("region", { name: "Filtros rápidos fijos" })).not.toBeInTheDocument();
  });

  it("S12: makes the desktop filter sidebar sticky with top offset, max-height, and vertical scroll", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse([makeProduct()], { headers: { "X-Total-Count": "1" } })
      )
    );

    render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Ray-Ban Aviator Classic");

    const aside = screen.getByRole("complementary", { name: "Filtros del catálogo" });
    const classes = aside.className.split(/\s+/);
    expect(classes).toContain("lg:sticky");
    expect(classes.some((c) => c.startsWith("lg:top-"))).toBe(true);
    expect(classes.some((c) => c.startsWith("lg:max-h-"))).toBe(true);
    expect(classes.some((c) => c === "overflow-y-auto" || c === "lg:overflow-y-auto")).toBe(true);
  });

  it("S13: shows back-to-top only above 1.5x viewport height, hides it when sheet is open, and scrolls/focuses smoothly", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse([makeProduct()], { headers: { "X-Total-Count": "1" } })
      )
    );

    render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Ray-Ban Aviator Classic");

    // Below threshold (800 * 1.5 = 1200).
    act(() => {
      Object.defineProperty(window, "scrollY", { writable: true, configurable: true, value: 1200 });
      window.dispatchEvent(new Event("scroll"));
    });
    expect(screen.queryByRole("button", { name: "Volver arriba" })).not.toBeInTheDocument();

    // Above threshold.
    act(() => {
      Object.defineProperty(window, "scrollY", { writable: true, configurable: true, value: 1201 });
      window.dispatchEvent(new Event("scroll"));
    });
    const backBtn = screen.getByRole("button", { name: "Volver arriba" });
    const btnClasses = backBtn.className.split(/\s+/);
    expect(btnClasses.some((c) => c === "h-11" || c === "min-h-11")).toBe(true);
    expect(btnClasses.some((c) => c === "w-11" || c === "min-w-11")).toBe(true);
    expect(btnClasses).toContain("focus-visible:ring-2");

    // Hidden while filter sheet is open.
    fireEvent.click(screen.getByRole("button", { name: "Filtros" }));
    expect(screen.queryByRole("button", { name: "Volver arriba" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Cerrar filtros" }));
    const visibleAgain = screen.getByRole("button", { name: "Volver arriba" });

    // Click scrolls smoothly and focuses search input without extra scroll.
    const searchInput = screen.getByRole("textbox", { name: "Buscar en el catálogo" });
    const focusSpy = vi.spyOn(searchInput, "focus");
    fireEvent.click(visibleAgain);
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
  });

  it("S13: uses instant scroll on back-to-top when prefers-reduced-motion is reduce", async () => {
    setupMatchMedia(false, { reducedMotion: true });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse([makeProduct()], { headers: { "X-Total-Count": "1" } })
      )
    );

    render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Ray-Ban Aviator Classic");

    act(() => {
      Object.defineProperty(window, "scrollY", { writable: true, configurable: true, value: 1500 });
      window.dispatchEvent(new Event("scroll"));
    });

    const backBtn = screen.getByRole("button", { name: "Volver arriba" });
    const searchInput = screen.getByRole("textbox", { name: "Buscar en el catálogo" });
    const focusSpy = vi.spyOn(searchInput, "focus");
    fireEvent.click(backBtn);

    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "instant" });
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
  });

  it("S17: syncs open state and unlocks scroll when native dialog close event fires", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse([makeProduct()], { headers: { "X-Total-Count": "1" } })
      )
    );

    document.documentElement.style.overflow = "auto";
    document.body.style.overflow = "scroll";

    render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Ray-Ban Aviator Classic");

    const openBtn = screen.getByRole("button", { name: "Filtros" });
    fireEvent.click(openBtn);

    const dialog = document.getElementById("panel-filtros") as HTMLDialogElement;
    expect(openBtn).toHaveAttribute("aria-expanded", "true");
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(document.body.style.overflow).toBe("scroll");

    // Simulate a native dialog close (without going through React's close button or cancel).
    act(() => {
      dialog.removeAttribute("open");
      dialog.dispatchEvent(new Event("close"));
    });

    expect(openBtn).toHaveAttribute("aria-expanded", "false");
    expect(document.documentElement.style.overflow).toBe("auto");
    expect(document.body.style.overflow).toBe("scroll");
  });

  it("S18: keeps the compact mobile bar mounted with inert + aria-hidden when hidden and reduced-motion transitions", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse([makeProduct()], { headers: { "X-Total-Count": "25" } })
      )
    );

    const { container } = render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Ray-Ban Aviator Classic");

    const searchSection = screen.getByRole("region", { name: "Buscar en el catálogo" });
    const compactBar = container.querySelector(
      '[aria-label="Filtros rápidos fijos"]'
    ) as HTMLElement;

    // Hidden initially: stays mounted, inert, aria-hidden, and not clickable.
    expect(compactBar).toBeInTheDocument();
    expect(compactBar).toHaveAttribute("aria-hidden", "true");
    expect(compactBar).toHaveAttribute("inert");

    const initialClasses = compactBar.className.split(/\s+/);
    expect(initialClasses).toContain("duration-base");
    expect(initialClasses).toContain("ease-out");
    expect(initialClasses).toContain("opacity-0");
    expect(initialClasses).toContain("pointer-events-none");
    expect(
      initialClasses.some((c) => c === "motion-reduce:transition-opacity" || c === "motion-reduce:transform-none")
    ).toBe(true);
    expect(initialClasses).toContain("motion-reduce:translate-y-0");

    // Visible once search scrolls out of view.
    act(() => {
      triggerIntersection(searchSection, false);
    });
    expect(compactBar).not.toHaveAttribute("aria-hidden", "true");
    expect(compactBar).not.toHaveAttribute("inert");
    const visibleClasses = compactBar.className.split(/\s+/);
    expect(visibleClasses).toContain("opacity-100");
    expect(visibleClasses).toContain("translate-y-0");
    expect(visibleClasses).toContain("pointer-events-auto");

    // Hidden again when search returns to view.
    act(() => {
      triggerIntersection(searchSection, true);
    });
    expect(compactBar).toBeInTheDocument();
    expect(compactBar).toHaveAttribute("aria-hidden", "true");
    expect(compactBar).toHaveAttribute("inert");
  });

  it("S19: keeps the back-to-top button mounted with inert + aria-hidden when hidden and reduced-motion transitions", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse([makeProduct()], { headers: { "X-Total-Count": "1" } })
      )
    );

    const { container } = render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Ray-Ban Aviator Classic");

    const backBtn = container.querySelector('[aria-label="Volver arriba"]') as HTMLElement;

    // Hidden initially: stays mounted, inert, aria-hidden, and not clickable.
    expect(backBtn).toBeInTheDocument();
    expect(backBtn).toHaveAttribute("aria-hidden", "true");
    expect(backBtn).toHaveAttribute("inert");

    const initialClasses = backBtn.className.split(/\s+/);
    expect(initialClasses).toContain("duration-base");
    expect(initialClasses).toContain("ease-out");
    expect(initialClasses).toContain("opacity-0");
    expect(initialClasses).toContain("pointer-events-none");
    expect(
      initialClasses.some((c) => c === "motion-reduce:transition-opacity" || c === "motion-reduce:transform-none")
    ).toBe(true);
    expect(initialClasses).toContain("motion-reduce:translate-y-0");

    // Visible above scroll threshold.
    act(() => {
      Object.defineProperty(window, "scrollY", { writable: true, configurable: true, value: 1300 });
      window.dispatchEvent(new Event("scroll"));
    });
    expect(backBtn).not.toHaveAttribute("aria-hidden", "true");
    expect(backBtn).not.toHaveAttribute("inert");
    const visibleClasses = backBtn.className.split(/\s+/);
    expect(visibleClasses).toContain("opacity-100");
    expect(visibleClasses).toContain("translate-y-0");
    expect(visibleClasses).toContain("pointer-events-auto");

    // Hidden (inert + aria-hidden) while filter sheet is open, still mounted.
    fireEvent.click(screen.getByRole("button", { name: "Filtros" }));
    expect(backBtn).toBeInTheDocument();
    expect(backBtn).toHaveAttribute("aria-hidden", "true");
    expect(backBtn).toHaveAttribute("inert");
  });

  it("S21a: releases scroll lock and resets lock count when CatalogExplorer unmounts while filter sheet is open", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse([makeProduct()], { headers: { "X-Total-Count": "1" } })
      )
    );

    document.documentElement.style.overflow = "scroll";
    document.body.style.overflow = "auto";

    const { unmount } = render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Ray-Ban Aviator Classic");

    fireEvent.click(screen.getByRole("button", { name: "Filtros" }));
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(document.body.style.overflow).toBe("auto");

    unmount();
    expect(document.documentElement.style.overflow).toBe("scroll");
    expect(document.body.style.overflow).toBe("auto");

    // Behavioral lock-count check: a fresh lock must capture and restore "clip".
    document.documentElement.style.overflow = "clip";
    const unlock = lockScroll();
    expect(document.documentElement.style.overflow).toBe("hidden");
    unlock();
    expect(document.documentElement.style.overflow).toBe("clip");
  });

  it("S21b: ends unlocked with original overflow after React.StrictMode double mount/unmount and rapid sheet open/close toggling", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() =>
        Promise.resolve(
          jsonResponse([makeProduct()], { headers: { "X-Total-Count": "1" } })
        )
      )
    );

    document.documentElement.style.overflow = "scroll";

    const { unmount } = render(
      <React.StrictMode>
        <CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />
      </React.StrictMode>
    );
    await screen.findByText("Ray-Ban Aviator Classic");

    const openBtn = screen.getByRole("button", { name: "Filtros" });
    for (let i = 0; i < 3; i += 1) {
      fireEvent.click(openBtn);
      fireEvent.click(screen.getByRole("button", { name: "Cerrar filtros" }));
    }

    expect(document.documentElement.style.overflow).toBe("scroll");

    // Lock count back to 0 check.
    document.documentElement.style.overflow = "clip";
    const unlock = lockScroll();
    unlock();
    expect(document.documentElement.style.overflow).toBe("clip");

    unmount();
  });

  it("S21c: cross-component overlap (filter sheet + Dialog + navbar controller) restores pre-existing overflow only after all three release", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse([makeProduct()], { headers: { "X-Total-Count": "1" } })
      )
    );

    document.documentElement.style.overflow = "scroll";
    document.body.style.overflow = "auto";
    const navbar = createScrollLockController();

    const { rerender } = render(
      <>
        <CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />
        <Dialog open={false} onOpenChange={() => {}} title="Price history">
          <p>History body</p>
        </Dialog>
      </>
    );
    await screen.findByText("Ray-Ban Aviator Classic");

    // Interleaved: sheet open -> dialog open -> navbar lock -> sheet close -> dialog close -> navbar release.
    fireEvent.click(screen.getByRole("button", { name: "Filtros" }));
    expect(document.documentElement.style.overflow).toBe("hidden");

    rerender(
      <>
        <CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />
        <Dialog open={true} onOpenChange={() => {}} title="Price history">
          <p>History body</p>
        </Dialog>
      </>
    );
    navbar.setLocked(true);

    fireEvent.click(screen.getByRole("button", { name: "Cerrar filtros" }));
    expect(document.documentElement.style.overflow).toBe("hidden");

    rerender(
      <>
        <CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />
        <Dialog open={false} onOpenChange={() => {}} title="Price history">
          <p>History body</p>
        </Dialog>
      </>
    );
    expect(document.documentElement.style.overflow).toBe("hidden");

    navbar.setLocked(false);
    expect(document.documentElement.style.overflow).toBe("scroll");
    expect(document.body.style.overflow).toBe("auto");
  });

  it("S21d: hidden compact bar and back-to-top cannot be activated by click and are excluded from focus", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse([makeProduct()], { headers: { "X-Total-Count": "25" } })
      )
    );

    const { container } = render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Ray-Ban Aviator Classic");

    const compactBar = container.querySelector(
      '[aria-label="Filtros rápidos fijos"]'
    ) as HTMLElement;
    const compactFiltrosBtn = compactBar.querySelector('button[aria-controls="panel-filtros"]') as HTMLButtonElement;
    const compactSearchBtn = compactBar.querySelector('button[aria-label="Ir al buscador"]') as HTMLButtonElement;
    const backBtn = container.querySelector('button[aria-label="Volver arriba"]') as HTMLButtonElement;
    const dialog = document.getElementById("panel-filtros") as HTMLDialogElement;

    expect(compactBar).toHaveAttribute("inert");
    expect(backBtn).toHaveAttribute("inert");
    expect(compactFiltrosBtn.tabIndex).toBe(-1);
    expect(compactSearchBtn.tabIndex).toBe(-1);
    expect(backBtn.tabIndex).toBe(-1);

    fireEvent.click(compactFiltrosBtn);
    expect(dialog.open).toBe(false);

    fireEvent.click(compactSearchBtn);
    expect(window.scrollTo).not.toHaveBeenCalled();

    fireEvent.click(backBtn);
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it("S21e: rapid IntersectionObserver flapping ends in the exact final state", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse([makeProduct()], { headers: { "X-Total-Count": "25" } })
      )
    );

    const { container } = render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Ray-Ban Aviator Classic");

    const searchSection = screen.getByRole("region", { name: "Buscar en el catálogo" });
    const compactBar = container.querySelector(
      '[aria-label="Filtros rápidos fijos"]'
    ) as HTMLElement;

    // Rapid flapping ending out of view (false -> compact bar visible).
    act(() => {
      for (const isIntersecting of [false, true, false, true, false, true, false]) {
        triggerIntersection(searchSection, isIntersecting);
      }
    });
    expect(compactBar).toHaveAttribute("aria-hidden", "false");
    expect(compactBar).not.toHaveAttribute("inert");
    expect(compactBar.className.split(/\s+/)).toContain("opacity-100");

    // Rapid flapping ending in view (true -> compact bar hidden).
    act(() => {
      for (const isIntersecting of [true, false, true, false, true, false, true]) {
        triggerIntersection(searchSection, isIntersecting);
      }
    });
    expect(compactBar).toHaveAttribute("aria-hidden", "true");
    expect(compactBar).toHaveAttribute("inert");
    expect(compactBar.className.split(/\s+/)).toContain("opacity-0");
  });

  it("S21f: resizing viewport to >=1024px while sheet is open closes the sheet AND unlocks scroll", async () => {
    const media = setupMatchMedia(false);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse([makeProduct()], { headers: { "X-Total-Count": "1" } })
      )
    );

    document.documentElement.style.overflow = "scroll";
    document.body.style.overflow = "auto";

    render(<CatalogExplorer apiBaseUrl={API_BASE} apiKey={API_KEY} />);
    await screen.findByText("Ray-Ban Aviator Classic");

    const openBtn = screen.getByRole("button", { name: "Filtros" });
    fireEvent.click(openBtn);

    const dialog = document.getElementById("panel-filtros") as HTMLDialogElement;
    expect(dialog.open).toBe(true);
    expect(document.documentElement.style.overflow).toBe("hidden");

    act(() => {
      media.setMatches(true);
    });

    expect(dialog.open).toBe(false);
    expect(openBtn).toHaveAttribute("aria-expanded", "false");
    expect(document.documentElement.style.overflow).toBe("scroll");
    expect(document.body.style.overflow).toBe("auto");

    // Behavioral lock-count check.
    document.documentElement.style.overflow = "clip";
    const unlock = lockScroll();
    unlock();
    expect(document.documentElement.style.overflow).toBe("clip");
  });
});
