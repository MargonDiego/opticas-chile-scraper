import "@testing-library/jest-dom/vitest";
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
});
