import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { Dialog } from "../ui/dialog";
import { lockScroll } from "@/lib/scroll-lock";

describe("Dialog scroll lock", () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    });
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
  });

  afterEach(() => {
    cleanup();
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
  });

  it("S16: locks documentElement only, never sets body overflow to hidden, and restores html overflow on close", () => {
    document.documentElement.style.overflow = "auto";
    document.body.style.overflow = "scroll";

    const { rerender } = render(
      <Dialog open={true} onOpenChange={() => {}} title="Price history">
        <p>Body</p>
      </Dialog>
    );

    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(document.body.style.overflow).toBe("scroll");

    rerender(
      <Dialog open={false} onOpenChange={() => {}} title="Price history">
        <p>Body</p>
      </Dialog>
    );

    expect(document.documentElement.style.overflow).toBe("auto");
    expect(document.body.style.overflow).toBe("scroll");
  });

  it("S16: participates in shared overlapping scroll lock so closing Dialog does not unlock while another lock is active", () => {
    document.documentElement.style.overflow = "auto";
    const releaseOther = lockScroll();

    const { rerender } = render(
      <Dialog open={true} onOpenChange={() => {}} title="Price history">
        <p>Body</p>
      </Dialog>
    );

    expect(document.documentElement.style.overflow).toBe("hidden");

    rerender(
      <Dialog open={false} onOpenChange={() => {}} title="Price history">
        <p>Body</p>
      </Dialog>
    );

    expect(document.documentElement.style.overflow).toBe("hidden");

    releaseOther();
    expect(document.documentElement.style.overflow).toBe("auto");
  });

  it("S21a: releases scroll lock and resets lock count when Dialog unmounts while open", () => {
    document.documentElement.style.overflow = "scroll";
    document.body.style.overflow = "auto";

    const { unmount } = render(
      <Dialog open={true} onOpenChange={() => {}} title="Price history">
        <p>Body</p>
      </Dialog>
    );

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

  it("S21b: ends unlocked with original overflow after React.StrictMode double mount/unmount and rapid open/close toggling", () => {
    document.documentElement.style.overflow = "scroll";

    const { rerender, unmount } = render(
      <React.StrictMode>
        <Dialog open={true} onOpenChange={() => {}} title="Price history">
          <p>Body</p>
        </Dialog>
      </React.StrictMode>
    );

    expect(document.documentElement.style.overflow).toBe("hidden");

    for (const nextOpen of [false, true, false, true, false]) {
      rerender(
        <React.StrictMode>
          <Dialog open={nextOpen} onOpenChange={() => {}} title="Price history">
            <p>Body</p>
          </Dialog>
        </React.StrictMode>
      );
    }

    expect(document.documentElement.style.overflow).toBe("scroll");

    // Lock count back to 0 check.
    document.documentElement.style.overflow = "clip";
    const unlock = lockScroll();
    unlock();
    expect(document.documentElement.style.overflow).toBe("clip");

    unmount();
  });
});
