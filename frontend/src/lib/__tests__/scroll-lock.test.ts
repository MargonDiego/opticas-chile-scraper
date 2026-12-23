import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createScrollLockController, lockScroll } from "../scroll-lock";

describe("lockScroll", () => {
  beforeEach(() => {
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
  });

  afterEach(() => {
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
  });

  it("locks documentElement overflow without modifying body overflow and restores exact original value", () => {
    document.documentElement.style.overflow = "auto";
    document.body.style.overflow = "scroll";

    const unlock = lockScroll();
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(document.body.style.overflow).toBe("scroll");

    unlock();
    expect(document.documentElement.style.overflow).toBe("auto");
    expect(document.body.style.overflow).toBe("scroll");
  });

  it("restores the original overflow only after all overlapping locks release", () => {
    document.documentElement.style.overflow = "clip";
    document.body.style.overflow = "visible";

    const unlockFirst = lockScroll();
    expect(document.documentElement.style.overflow).toBe("hidden");

    const unlockSecond = lockScroll();
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(document.body.style.overflow).toBe("visible");

    unlockFirst();
    expect(document.documentElement.style.overflow).toBe("hidden");

    unlockSecond();
    expect(document.documentElement.style.overflow).toBe("clip");
    expect(document.body.style.overflow).toBe("visible");
  });

  it("treats releasing the same lock twice as a safe no-op", () => {
    document.documentElement.style.overflow = "auto";

    const unlockFirst = lockScroll();
    const unlockSecond = lockScroll();

    unlockFirst();
    unlockFirst();
    expect(document.documentElement.style.overflow).toBe("hidden");

    unlockSecond();
    expect(document.documentElement.style.overflow).toBe("auto");
  });

  it("restores an empty inline overflow when none was previously set", () => {
    document.documentElement.style.overflow = "";

    const unlock = lockScroll();
    expect(document.documentElement.style.overflow).toBe("hidden");

    unlock();
    expect(document.documentElement.style.overflow).toBe("");
  });
});

describe("createScrollLockController", () => {
  beforeEach(() => {
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
    document.body.classList.remove("overflow-hidden");
  });

  afterEach(() => {
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
    document.body.classList.remove("overflow-hidden");
  });

  it("locks html only (never body) on repeated setLocked(true) and restores on setLocked(false)", () => {
    document.documentElement.style.overflow = "auto";
    document.body.style.overflow = "scroll";
    const controller = createScrollLockController();

    controller.setLocked(true);
    controller.setLocked(true);
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(document.body.style.overflow).toBe("scroll");
    expect(document.body.classList.contains("overflow-hidden")).toBe(false);

    controller.setLocked(false);
    expect(document.documentElement.style.overflow).toBe("auto");
    expect(document.body.style.overflow).toBe("scroll");
  });

  it("participates in overlapping locks and releases safely on double release", () => {
    document.documentElement.style.overflow = "auto";
    const otherUnlock = lockScroll();
    const controller = createScrollLockController();

    controller.setLocked(true);
    controller.release();
    controller.release();
    expect(document.documentElement.style.overflow).toBe("hidden");

    otherUnlock();
    expect(document.documentElement.style.overflow).toBe("auto");
  });

  it("S21c: cross-component overlap released in reverse and interleaved order restores pre-existing overflow only after the last release", () => {
    document.documentElement.style.overflow = "scroll";
    document.body.style.overflow = "auto";

    // Reverse order: sheet -> dialog -> navbar, release navbar -> dialog -> sheet.
    const unlockSheet = lockScroll();
    const unlockDialog = lockScroll();
    const navbar = createScrollLockController();
    navbar.setLocked(true);
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(document.body.style.overflow).toBe("auto");

    navbar.setLocked(false);
    expect(document.documentElement.style.overflow).toBe("hidden");

    unlockDialog();
    expect(document.documentElement.style.overflow).toBe("hidden");

    unlockSheet();
    expect(document.documentElement.style.overflow).toBe("scroll");
    expect(document.body.style.overflow).toBe("auto");

    // Interleaved order: sheet opens -> dialog opens -> sheet closes -> navbar opens -> dialog closes -> navbar closes.
    const sheet2 = lockScroll();
    const dialog2 = lockScroll();
    expect(document.documentElement.style.overflow).toBe("hidden");

    sheet2();
    expect(document.documentElement.style.overflow).toBe("hidden");

    navbar.setLocked(true);
    dialog2();
    expect(document.documentElement.style.overflow).toBe("hidden");

    navbar.setLocked(false);
    expect(document.documentElement.style.overflow).toBe("scroll");
    expect(document.body.style.overflow).toBe("auto");
  });
});
