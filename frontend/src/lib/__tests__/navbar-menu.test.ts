import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initNavbarMenu, type NavbarMenuController } from "../navbar-menu";

function setupMatchMedia(initialMatches = false) {
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  let matches = initialMatches;

  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      media: query,
      get matches() {
        return matches;
      },
      onchange: null,
      addEventListener: vi.fn((type: string, cb: (event: MediaQueryListEvent) => void) => {
        if (type === "change") listeners.add(cb);
      }),
      removeEventListener: vi.fn((type: string, cb: (event: MediaQueryListEvent) => void) => {
        if (type === "change") listeners.delete(cb);
      }),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });

  return {
    setMatches(next: boolean) {
      matches = next;
      const event = { matches: next, media: "(min-width: 1024px)" } as MediaQueryListEvent;
      for (const listener of listeners) listener(event);
    },
  };
}

function createNavbarDom() {
  document.body.innerHTML = `
    <header>
      <a id="logo-inicio" href="/">Ópticas Chile</a>
      <button type="button" id="boton-menu" aria-label="Abrir menú" aria-expanded="false">
        <svg id="icono-menu"></svg>
        <svg id="icono-cerrar" class="hidden"></svg>
      </button>
      <div id="menu-movil" class="hidden">
        <a href="#buscar">Catálogo</a>
      </div>
    </header>
  `;

  return {
    button: document.querySelector<HTMLButtonElement>("#boton-menu")!,
    panel: document.querySelector<HTMLElement>("#menu-movil")!,
    iconMenu: document.querySelector<SVGElement>("#icono-menu")!,
    iconClose: document.querySelector<SVGElement>("#icono-cerrar")!,
    homeLink: document.querySelector<HTMLAnchorElement>("#logo-inicio")!,
  };
}

describe("initNavbarMenu", () => {
  let controller: NavbarMenuController | null = null;
  let media: ReturnType<typeof setupMatchMedia>;

  beforeEach(() => {
    media = setupMatchMedia(false);
    document.documentElement.style.overflow = "scroll";
    document.body.style.overflow = "auto";
    window.scrollTo = vi.fn();
  });

  afterEach(() => {
    controller?.destroy();
    controller = null;
    document.body.innerHTML = "";
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
  });

  it("S21g: closes via toggle button and releases scroll lock", () => {
    const els = createNavbarDom();
    controller = initNavbarMenu(els);
    expect(controller).not.toBeNull();

    els.button.click();
    expect(els.button.getAttribute("aria-expanded")).toBe("true");
    expect(els.button.getAttribute("aria-label")).toBe("Cerrar menú");
    expect(els.panel.classList.contains("hidden")).toBe(false);
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(document.body.style.overflow).toBe("auto");

    els.button.click();
    expect(els.button.getAttribute("aria-expanded")).toBe("false");
    expect(els.button.getAttribute("aria-label")).toBe("Abrir menú");
    expect(els.panel.classList.contains("hidden")).toBe(true);
    expect(els.iconMenu.classList.contains("hidden")).toBe(false);
    expect(els.iconClose.classList.contains("hidden")).toBe(true);
    expect(document.documentElement.style.overflow).toBe("scroll");
  });

  it("S21g: closes via Escape key, returns focus to button, and releases scroll lock", () => {
    const els = createNavbarDom();
    controller = initNavbarMenu(els);
    const focusSpy = vi.spyOn(els.button, "focus");

    els.button.click();
    expect(document.documentElement.style.overflow).toBe("hidden");

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

    expect(els.button.getAttribute("aria-expanded")).toBe("false");
    expect(els.panel.classList.contains("hidden")).toBe(true);
    expect(focusSpy).toHaveBeenCalledTimes(1);
    expect(document.documentElement.style.overflow).toBe("scroll");
  });

  it("S21g: closes via link click inside the panel and releases scroll lock", () => {
    const els = createNavbarDom();
    controller = initNavbarMenu(els);
    const link = els.panel.querySelector("a")!;

    els.button.click();
    expect(document.documentElement.style.overflow).toBe("hidden");

    link.click();

    expect(els.button.getAttribute("aria-expanded")).toBe("false");
    expect(els.panel.classList.contains("hidden")).toBe(true);
    expect(document.documentElement.style.overflow).toBe("scroll");
  });

  it("S21g: closes via viewport resize to lg (>=1024px) and releases scroll lock", () => {
    const els = createNavbarDom();
    controller = initNavbarMenu(els);

    els.button.click();
    expect(document.documentElement.style.overflow).toBe("hidden");

    media.setMatches(true);

    expect(els.button.getAttribute("aria-expanded")).toBe("false");
    expect(els.panel.classList.contains("hidden")).toBe(true);
    expect(document.documentElement.style.overflow).toBe("scroll");
  });

  it("S21g: opening twice does not double-lock scroll and closing once restores original overflow", () => {
    const els = createNavbarDom();
    controller = initNavbarMenu(els)!;

    controller.setOpen(true);
    controller.setOpen(true);
    expect(document.documentElement.style.overflow).toBe("hidden");

    controller.setOpen(false);
    expect(document.documentElement.style.overflow).toBe("scroll");
    expect(document.body.style.overflow).toBe("auto");

    // Second init on the same bound button is a no-op.
    expect(initNavbarMenu(els)).toBeNull();
  });

  it("S21g: destroy releases an active scroll lock and unbinds listeners", () => {
    const els = createNavbarDom();
    controller = initNavbarMenu(els)!;

    controller.setOpen(true);
    expect(document.documentElement.style.overflow).toBe("hidden");

    controller.destroy();
    controller = null;

    expect(document.documentElement.style.overflow).toBe("scroll");

    // Clicking after destroy must not re-lock scroll.
    els.button.click();
    expect(document.documentElement.style.overflow).toBe("scroll");
  });
});
