let lockCount = 0;
let previousOverflow: string | null = null;

/**
 * Lock document scroll by setting `overflow: hidden` on `<html>` only.
 * Never locks `<body>`, because making `<body>` a scroll container breaks
 * `position: sticky` on the navbar and jumps it off-screen.
 *
 * Overlapping locks are reference-counted so the original
 * `document.documentElement.style.overflow` is restored only after every lock
 * has been released.
 */
export function lockScroll(): () => void {
  if (typeof document === "undefined") {
    return () => {};
  }

  if (lockCount === 0) {
    previousOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
  }
  lockCount += 1;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0 && previousOverflow !== null) {
      document.documentElement.style.overflow = previousOverflow;
      previousOverflow = null;
    }
  };
}

/**
 * Toggle-style wrapper over lockScroll() for imperative scripts (e.g. Navbar)
 * that switch between open and closed states.
 */
export function createScrollLockController(): {
  setLocked: (locked: boolean) => void;
  release: () => void;
} {
  let releaseLock: (() => void) | null = null;

  const release = (): void => {
    if (releaseLock) {
      const fn = releaseLock;
      releaseLock = null;
      fn();
    }
  };

  const setLocked = (locked: boolean): void => {
    if (locked) {
      if (!releaseLock) releaseLock = lockScroll();
    } else {
      release();
    }
  };

  return { setLocked, release };
}
