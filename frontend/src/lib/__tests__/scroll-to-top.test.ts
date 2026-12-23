import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleHomeLinkClick, scrollToTop } from "../scroll-to-top";

function setReducedMotion(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      media: query,
      matches: query.includes("prefers-reduced-motion: reduce") ? matches : false,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

function makeLink(href: string): HTMLAnchorElement {
  const link = document.createElement("a");
  link.href = href;
  return link;
}

describe("scroll-to-top", () => {
  beforeEach(() => {
    window.history.pushState({}, "", "/");
    window.scrollTo = vi.fn();
    setReducedMotion(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("scrolls smoothly to top by default", () => {
    scrollToTop();
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
  });

  it("scrolls instantly to top when prefers-reduced-motion is reduce", () => {
    setReducedMotion(true);
    scrollToTop();
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "instant" });
  });

  it.each([
    ["metaKey", { metaKey: true, button: 0 }],
    ["ctrlKey", { ctrlKey: true, button: 0 }],
    ["shiftKey", { shiftKey: true, button: 0 }],
    ["altKey", { altKey: true, button: 0 }],
    ["middle button", { button: 1 }],
    ["right button", { button: 2 }],
  ])("returns false and does nothing on modified/non-left click (%s)", (_label, init) => {
    const link = makeLink("/");
    const event = new MouseEvent("click", { bubbles: true, cancelable: true, ...init });
    const onBeforeScroll = vi.fn();

    const handled = handleHomeLinkClick(event, link, onBeforeScroll);

    expect(handled).toBe(false);
    expect(event.defaultPrevented).toBe(false);
    expect(onBeforeScroll).not.toHaveBeenCalled();
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it("returns false and does nothing when clicking a link for a different pathname", () => {
    window.history.pushState({}, "", "/otra-pagina");
    const link = makeLink("/");
    const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    const onBeforeScroll = vi.fn();

    const handled = handleHomeLinkClick(event, link, onBeforeScroll);

    expect(handled).toBe(false);
    expect(event.defaultPrevented).toBe(false);
    expect(onBeforeScroll).not.toHaveBeenCalled();
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it("prevents default, calls onBeforeScroll before scrolling, and scrolls smoothly on same pathname", () => {
    const link = makeLink("/");
    const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    const callOrder: string[] = [];
    const onBeforeScroll = vi.fn(() => callOrder.push("before"));
    window.scrollTo = vi.fn(() => {
      callOrder.push("scroll");
    });

    const handled = handleHomeLinkClick(event, link, onBeforeScroll);

    expect(handled).toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(onBeforeScroll).toHaveBeenCalledTimes(1);
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
    expect(callOrder).toEqual(["before", "scroll"]);
  });

  it("uses instant scroll on same pathname when prefers-reduced-motion is reduce", () => {
    setReducedMotion(true);
    const link = makeLink("/");
    const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });

    const handled = handleHomeLinkClick(event, link);

    expect(handled).toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "instant" });
  });
});
