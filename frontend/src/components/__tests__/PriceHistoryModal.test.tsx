import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PriceHistoryModal } from "../PriceHistoryModal";

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function malformedJsonResponse(status = 200): Response {
  return new Response("{not valid json", {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeProduct(overrides: Record<string, unknown> = {}) {
  return {
    id: "prod-1",
    store: "gmo",
    brand: "Ray-Ban",
    model_name: "Aviator Classic",
    category: "sol",
    url: "https://example.com/aviator",
    image_url: "https://example.com/aviator.jpg",
    current_price_normal: 120000,
    current_price_discount: 90000,
    current_in_stock: true,
    updated_at: new Date().toISOString(),
    price_snapshots: [
      {
        id: 1,
        price_normal: 120000,
        price_discount: 100000,
        discount_percentage: 17,
        is_in_stock: true,
        scraped_at: "2026-12-01T12:00:00.000Z",
      },
      {
        id: 2,
        price_normal: 120000,
        price_discount: 90000,
        discount_percentage: 25,
        is_in_stock: true,
        scraped_at: "2026-12-10T12:00:00.000Z",
      },
    ],
    ...overrides,
  };
}

function makeComparison(overrides: Record<string, unknown> = {}) {
  return {
    canonical_key: "ray-ban-aviator",
    base_product_id: "prod-1",
    brand: "Ray-Ban",
    canonical_model: "Aviator Classic",
    category: "sol",
    total_stores: 2,
    total_listings: 2,
    cheapest_store: "ryk",
    lowest_price: 80000,
    highest_price: 90000,
    max_arbitrage_amount: 10000,
    max_arbitrage_percentage: 11,
    matches: [
      {
        product_id: "prod-1",
        store: "gmo",
        brand: "Ray-Ban",
        model_name: "Aviator Classic",
        url: "https://example.com/gmo/aviator",
        price_normal: 120000,
        price_discount: 90000,
        effective_price: 90000,
        discount_percentage: 25,
        is_in_stock: true,
        savings_vs_base: 0,
        is_base_product: true,
      },
      {
        product_id: "prod-2",
        store: "ryk",
        brand: "Ray-Ban",
        model_name: "Aviator Classic",
        url: "https://example.com/ryk/aviator",
        price_normal: 100000,
        price_discount: 80000,
        effective_price: 80000,
        discount_percentage: 20,
        is_in_stock: true,
        savings_vs_base: 10000,
        is_base_product: false,
      },
    ],
    ...overrides,
  };
}

const API_BASE = "https://api.test";
const API_KEY = "test-key";

describe("PriceHistoryModal (pessimistic U1)", () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    });

    class MockResizeObserver {
      private cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb;
      }
      observe(target: Element) {
        this.cb(
          [
            {
              target,
              contentRect: { width: 320, height: 240 } as DOMRectReadOnly,
            } as ResizeObserverEntry,
          ],
          this as unknown as ResizeObserver
        );
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", MockResizeObserver);

    Element.prototype.getBoundingClientRect = vi.fn(() => ({
      width: 320,
      height: 240,
      top: 0,
      left: 0,
      right: 320,
      bottom: 240,
      x: 0,
      y: 0,
      toJSON: () => {},
    }));

    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
  });

  it("shows error state when product fetch returns 404 even if compare succeeds", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.endsWith("/compare")) return Promise.resolve(jsonResponse(makeComparison()));
        return Promise.resolve(new Response("Not found", { status: 404 }));
      })
    );

    render(
      <PriceHistoryModal
        productId="missing"
        onClose={() => {}}
        apiBaseUrl={API_BASE}
        apiKey={API_KEY}
      />
    );

    expect(
      await screen.findByText(/No se pudo cargar la información del producto/i)
    ).toBeInTheDocument();
  });

  it("keeps product history visible when compare fetch returns 500", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.endsWith("/compare")) {
          return Promise.resolve(new Response("Server error", { status: 500 }));
        }
        return Promise.resolve(jsonResponse(makeProduct()));
      })
    );

    render(
      <PriceHistoryModal
        productId="prod-1"
        onClose={() => {}}
        apiBaseUrl={API_BASE}
        apiKey={API_KEY}
      />
    );

    expect(await screen.findByText("Precio de Aviator Classic")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /Comparar tiendas/i }));
    expect(
      screen.getByText(/No se encontraron otras publicaciones de este modelo/i)
    ).toBeInTheDocument();
  });

  it("keeps product history visible when compare fetch rejects with network error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.endsWith("/compare")) {
          return Promise.reject(new TypeError("Network failure"));
        }
        return Promise.resolve(jsonResponse(makeProduct()));
      })
    );

    render(
      <PriceHistoryModal
        productId="prod-1"
        onClose={() => {}}
        apiBaseUrl={API_BASE}
        apiKey={API_KEY}
      />
    );

    expect(await screen.findByText("Precio de Aviator Classic")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /Comparar tiendas/i }));
    expect(
      screen.getByText(/No se encontraron otras publicaciones de este modelo/i)
    ).toBeInTheDocument();
  });

  it("shows error state when product fetch returns malformed JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.endsWith("/compare")) return Promise.resolve(jsonResponse(makeComparison()));
        return Promise.resolve(malformedJsonResponse());
      })
    );

    render(
      <PriceHistoryModal
        productId="prod-1"
        onClose={() => {}}
        apiBaseUrl={API_BASE}
        apiKey={API_KEY}
      />
    );

    expect(
      await screen.findByText(/No se pudo cargar la información del producto/i)
    ).toBeInTheDocument();
  });

  it("keeps product history visible when compare fetch returns malformed JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.endsWith("/compare")) return Promise.resolve(malformedJsonResponse());
        return Promise.resolve(jsonResponse(makeProduct()));
      })
    );

    render(
      <PriceHistoryModal
        productId="prod-1"
        onClose={() => {}}
        apiBaseUrl={API_BASE}
        apiKey={API_KEY}
      />
    );

    expect(await screen.findByText("Precio de Aviator Classic")).toBeInTheDocument();
  });

  it("does not crash when comparison payload is missing the matches array", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.endsWith("/compare")) {
          return Promise.resolve(jsonResponse({ total_stores: 1, total_listings: 1 }));
        }
        return Promise.resolve(jsonResponse(makeProduct()));
      })
    );

    render(
      <PriceHistoryModal
        productId="prod-1"
        onClose={() => {}}
        apiBaseUrl={API_BASE}
        apiKey={API_KEY}
      />
    );

    expect(await screen.findByText("Precio de Aviator Classic")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /Comparar tiendas/i }));
    expect(
      screen.getByText(/No se encontraron otras publicaciones de este modelo/i)
    ).toBeInTheDocument();
  });

  it("handles empty snapshot history without NaN or chart crash", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.endsWith("/compare")) return Promise.resolve(jsonResponse(makeComparison({ matches: [] })));
        return Promise.resolve(jsonResponse(makeProduct({ price_snapshots: [] })));
      })
    );

    render(
      <PriceHistoryModal
        productId="prod-1"
        onClose={() => {}}
        apiBaseUrl={API_BASE}
        apiKey={API_KEY}
      />
    );

    expect(
      await screen.findByText(/No hay suficientes registros temporales aún/i)
    ).toBeInTheDocument();
    expect(screen.getByText("Sin mediciones")).toBeInTheDocument();
    expect(screen.getByText("Capturas registradas (0)")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /Serie de precios/i })).not.toBeInTheDocument();
  });

  it("renders a single snapshot chart cleanly without division by zero", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.endsWith("/compare")) return Promise.resolve(jsonResponse(makeComparison({ matches: [] })));
        return Promise.resolve(
          jsonResponse(
            makeProduct({
              price_snapshots: [
                {
                  id: 10,
                  price_normal: 75000,
                  price_discount: null,
                  discount_percentage: null,
                  is_in_stock: true,
                  scraped_at: "2026-12-10T12:00:00.000Z",
                },
              ],
            })
          )
        );
      })
    );

    render(
      <PriceHistoryModal
        productId="prod-1"
        onClose={() => {}}
        apiBaseUrl={API_BASE}
        apiKey={API_KEY}
      />
    );

    const chart = await screen.findByRole("img", { name: /Serie de precios de Aviator Classic/i });
    expect(chart).toBeInTheDocument();
    expect(chart.innerHTML).not.toContain("NaN");
    expect(chart.innerHTML).not.toContain("Infinity");
    expect(screen.getByText("Capturas registradas (1)")).toBeInTheDocument();
  });

  it("discards null, zero, negative, and corrupt (<1000) snapshots and avoids negative current price", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.endsWith("/compare")) return Promise.resolve(jsonResponse(makeComparison({ matches: [] })));
        return Promise.resolve(
          jsonResponse(
            makeProduct({
              current_price_normal: 80000,
              current_price_discount: -1500,
              price_snapshots: [
                { id: 1, price_normal: 0, price_discount: null, discount_percentage: null, is_in_stock: true, scraped_at: "2026-12-01T10:00:00.000Z" },
                { id: 2, price_normal: -5000, price_discount: null, discount_percentage: null, is_in_stock: true, scraped_at: "2026-12-02T10:00:00.000Z" },
                { id: 3, price_normal: 999, price_discount: null, discount_percentage: null, is_in_stock: true, scraped_at: "2026-12-03T10:00:00.000Z" },
                { id: 4, price_normal: null, price_discount: null, discount_percentage: null, is_in_stock: false, scraped_at: "2026-12-04T10:00:00.000Z" },
                { id: 5, price_normal: 80000, price_discount: -500, discount_percentage: null, is_in_stock: true, scraped_at: "2026-12-05T10:00:00.000Z" },
              ],
            })
          )
        );
      })
    );

    render(
      <PriceHistoryModal
        productId="prod-1"
        onClose={() => {}}
        apiBaseUrl={API_BASE}
        apiKey={API_KEY}
      />
    );

    expect(await screen.findByText("Precio de Aviator Classic")).toBeInTheDocument();
    // Corrupt snapshots 1-4 are filtered out; snapshot 5 has valid price_normal 80000 and corrupt negative discount -500.
    expect(screen.getByText("Capturas registradas (1)")).toBeInTheDocument();
    expect(screen.queryByText(/-\$\s*1\.500/)).not.toBeInTheDocument();
    expect(screen.queryByText(/-null%/)).not.toBeInTheDocument();
  });

  it("does not render '-null%' when a discounted snapshot lacks discount_percentage", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.endsWith("/compare")) return Promise.resolve(jsonResponse(makeComparison({ matches: [] })));
        return Promise.resolve(
          jsonResponse(
            makeProduct({
              price_snapshots: [
                {
                  id: 1,
                  price_normal: 100000,
                  price_discount: 75000,
                  discount_percentage: null,
                  is_in_stock: true,
                  scraped_at: "2026-12-05T10:00:00.000Z",
                },
              ],
            })
          )
        );
      })
    );

    render(
      <PriceHistoryModal
        productId="prod-1"
        onClose={() => {}}
        apiBaseUrl={API_BASE}
        apiKey={API_KEY}
      />
    );

    expect(await screen.findByText("Capturas registradas (1)")).toBeInTheDocument();
    expect(screen.queryByText(/-null%/)).not.toBeInTheDocument();
    expect(screen.queryByText(/-undefined%/)).not.toBeInTheDocument();
    expect(screen.queryByText("-%")).not.toBeInTheDocument();
  });

  it("handles compare list with empty matches and unknown store ids without crashing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.endsWith("/compare")) {
          return Promise.resolve(
            jsonResponse(
              makeComparison({
                total_stores: 2,
                total_listings: 2,
                lowest_price: 70000,
                matches: [
                  {
                    product_id: "prod-1",
                    store: "optica_misteriosa",
                    brand: "Ray-Ban",
                    model_name: "Aviator Classic",
                    url: "https://example.com/1",
                    effective_price: 90000,
                    is_in_stock: true,
                    savings_vs_base: 0,
                    is_base_product: true,
                  },
                  {
                    product_id: "prod-2",
                    store: "otra_tienda_x",
                    brand: "Ray-Ban",
                    model_name: "Aviator Classic",
                    url: "https://example.com/2",
                    effective_price: 70000,
                    is_in_stock: true,
                    savings_vs_base: 20000,
                    is_base_product: false,
                  },
                  {
                    product_id: "prod-3",
                    store: "tienda_cero",
                    brand: "Ray-Ban",
                    model_name: "Aviator Classic",
                    url: "https://example.com/3",
                    effective_price: 0,
                    is_in_stock: false,
                    savings_vs_base: 0,
                    is_base_product: false,
                  },
                ],
              })
            )
          );
        }
        return Promise.resolve(jsonResponse(makeProduct({ store: "optica_misteriosa" })));
      })
    );

    render(
      <PriceHistoryModal
        productId="prod-1"
        onClose={() => {}}
        apiBaseUrl={API_BASE}
        apiKey={API_KEY}
      />
    );

    expect(await screen.findByText("Precio de Aviator Classic")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /Comparar tiendas/i }));
    expect(screen.getAllByText("optica_misteriosa").length).toBeGreaterThan(0);
    expect(screen.getByText(/En otra_tienda_x este modelo está/i)).toBeInTheDocument();
    expect(screen.getByText("A consultar")).toBeInTheDocument();
  });

  it("ignores stale response when productId switches quickly and aborts previous request", async () => {
    const deferredA = createDeferred<Response>();
    const deferredCompA = createDeferred<Response>();
    const deferredB = createDeferred<Response>();
    const deferredCompB = createDeferred<Response>();
    const signals: Record<string, AbortSignal | undefined> = {};

    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) => {
        signals[url] = init?.signal;
        if (url.endsWith("/products/A")) return deferredA.promise;
        if (url.endsWith("/products/A/compare")) return deferredCompA.promise;
        if (url.endsWith("/products/B")) return deferredB.promise;
        if (url.endsWith("/products/B/compare")) return deferredCompB.promise;
        return Promise.resolve(new Response("Unexpected", { status: 500 }));
      })
    );

    const { rerender } = render(
      <PriceHistoryModal
        productId="A"
        onClose={() => {}}
        apiBaseUrl={API_BASE}
        apiKey={API_KEY}
      />
    );

    rerender(
      <PriceHistoryModal
        productId="B"
        onClose={() => {}}
        apiBaseUrl={API_BASE}
        apiKey={API_KEY}
      />
    );

    expect(signals[`${API_BASE}/api/products/A`]?.aborted).toBe(true);
    expect(signals[`${API_BASE}/api/products/A/compare`]?.aborted).toBe(true);

    await act(async () => {
      deferredB.resolve(jsonResponse(makeProduct({ id: "B", model_name: "Model B Newer" })));
      deferredCompB.resolve(jsonResponse(makeComparison({ base_product_id: "B", matches: [] })));
    });

    expect(await screen.findByText("Precio de Model B Newer")).toBeInTheDocument();

    // Now resolve slow stale A after B is already rendered.
    await act(async () => {
      deferredA.resolve(jsonResponse(makeProduct({ id: "A", model_name: "Model A Stale" })));
      deferredCompA.resolve(jsonResponse(makeComparison({ base_product_id: "A", matches: [] })));
    });

    expect(screen.getByText("Precio de Model B Newer")).toBeInTheDocument();
    expect(screen.queryByText("Precio de Model A Stale")).not.toBeInTheDocument();
  });

  it("clears previous product when switching to a failing product id", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.includes("/products/A")) {
          return url.endsWith("/compare")
            ? Promise.resolve(jsonResponse(makeComparison({ matches: [] })))
            : Promise.resolve(jsonResponse(makeProduct({ id: "A", model_name: "Model A Good" })));
        }
        return Promise.resolve(new Response("Boom", { status: 500 }));
      })
    );

    const { rerender } = render(
      <PriceHistoryModal
        productId="A"
        onClose={() => {}}
        apiBaseUrl={API_BASE}
        apiKey={API_KEY}
      />
    );

    expect(await screen.findByText("Precio de Model A Good")).toBeInTheDocument();

    rerender(
      <PriceHistoryModal
        productId="B"
        onClose={() => {}}
        apiBaseUrl={API_BASE}
        apiKey={API_KEY}
      />
    );

    expect(
      await screen.findByText(/No se pudo cargar la información del producto/i)
    ).toBeInTheDocument();
    expect(screen.queryByText("Precio de Model A Good")).not.toBeInTheDocument();
  });

  it("aborts fetches, avoids updating state, and releases scroll lock when closed while loading", async () => {
    const deferredProd = createDeferred<Response>();
    const deferredComp = createDeferred<Response>();
    const signals: AbortSignal[] = [];

    document.documentElement.style.overflow = "auto";

    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        if (init?.signal) signals.push(init.signal);
        return _url.endsWith("/compare") ? deferredComp.promise : deferredProd.promise;
      })
    );

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const { rerender } = render(
      <PriceHistoryModal
        productId="prod-slow"
        onClose={() => {}}
        apiBaseUrl={API_BASE}
        apiKey={API_KEY}
      />
    );

    expect(document.documentElement.style.overflow).toBe("hidden");

    rerender(
      <PriceHistoryModal
        productId={null}
        onClose={() => {}}
        apiBaseUrl={API_BASE}
        apiKey={API_KEY}
      />
    );

    expect(document.documentElement.style.overflow).toBe("auto");
    expect(signals.length).toBe(2);
    expect(signals.every((s) => s.aborted)).toBe(true);

    await act(async () => {
      deferredProd.resolve(jsonResponse(makeProduct({ id: "prod-slow", model_name: "Ghost Product" })));
      deferredComp.resolve(jsonResponse(makeComparison({ matches: [] })));
    });

    expect(document.documentElement.style.overflow).toBe("auto");
    expect(screen.queryByText("Precio de Ghost Product")).not.toBeInTheDocument();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("resets active tab and body scroll position when reopened", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.endsWith("/compare")) return Promise.resolve(jsonResponse(makeComparison()));
        return Promise.resolve(jsonResponse(makeProduct()));
      })
    );

    const { rerender } = render(
      <PriceHistoryModal
        productId="prod-1"
        onClose={() => {}}
        apiBaseUrl={API_BASE}
        apiKey={API_KEY}
      />
    );

    await screen.findByText("Precio de Aviator Classic");

    fireEvent.click(screen.getByRole("tab", { name: /Comparar tiendas/i }));
    expect(screen.getByRole("tab", { name: /Comparar tiendas/i })).toHaveAttribute(
      "aria-selected",
      "true"
    );

    const scrollContainer = document.querySelector(".overflow-y-auto") as HTMLElement;
    expect(scrollContainer).not.toBeNull();
    scrollContainer.scrollTop = 280;

    rerender(
      <PriceHistoryModal
        productId={null}
        onClose={() => {}}
        apiBaseUrl={API_BASE}
        apiKey={API_KEY}
      />
    );

    rerender(
      <PriceHistoryModal
        productId="prod-1"
        onClose={() => {}}
        apiBaseUrl={API_BASE}
        apiKey={API_KEY}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole("tab", { name: /Historial de precios/i })).toHaveAttribute(
        "aria-selected",
        "true"
      );
      expect(scrollContainer.scrollTop).toBe(0);
    });
  });

  it("closes on Escape (native cancel event) and backdrop click, but not inside panel click", async () => {
    const onClose = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.endsWith("/compare")) return Promise.resolve(jsonResponse(makeComparison()));
        return Promise.resolve(jsonResponse(makeProduct()));
      })
    );

    render(
      <PriceHistoryModal
        productId="prod-1"
        onClose={onClose}
        apiBaseUrl={API_BASE}
        apiKey={API_KEY}
      />
    );

    const title = await screen.findByText("Precio de Aviator Classic");
    fireEvent.click(title);
    expect(onClose).not.toHaveBeenCalled();

    const dialog = document.querySelector("dialog") as HTMLDialogElement;
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(1);

    const cancelEvent = new Event("cancel", { cancelable: true });
    dialog.dispatchEvent(cancelEvent);
    expect(cancelEvent.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("wraps very long unbroken model and brand names cleanly inside the modal", async () => {
    const longModel = "A".repeat(120);
    const longBrand = "B".repeat(100);
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.endsWith("/compare")) {
          return Promise.resolve(
            jsonResponse(
              makeComparison({
                matches: [
                  {
                    product_id: "prod-long",
                    store: "gmo",
                    brand: longBrand,
                    model_name: longModel,
                    url: "https://example.com/long",
                    effective_price: 90000,
                    is_in_stock: true,
                    savings_vs_base: 0,
                    is_base_product: true,
                  },
                ],
              })
            )
          );
        }
        return Promise.resolve(
          jsonResponse(
            makeProduct({
              id: "prod-long",
              brand: longBrand,
              model_name: longModel,
            })
          )
        );
      })
    );

    render(
      <PriceHistoryModal
        productId="prod-long"
        onClose={() => {}}
        apiBaseUrl={API_BASE}
        apiKey={API_KEY}
      />
    );

    const brandEl = await screen.findByText(longBrand);
    expect(brandEl).toHaveClass("break-words");

    fireEvent.click(screen.getByRole("tab", { name: /Comparar tiendas/i }));
    const compareModelEl = screen.getByText(longModel);
    expect(compareModelEl).toHaveClass("break-words");
  });
});
