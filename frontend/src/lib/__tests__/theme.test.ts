import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  THEME_BOOT_SCRIPT,
  THEME_COLORS,
  THEME_STORAGE_KEY,
  applyTheme,
  initThemeToggle as initThemeToggleRaw,
  nextTheme,
  parseTheme,
  readStoredTheme,
  writeStoredTheme,
  type ThemeMode,
} from "../theme";

const root = () => document.documentElement;

// Track every controller so window listeners never leak between tests.
const controllers: Array<{ destroy: () => void }> = [];
function initThemeToggle(...args: Parameters<typeof initThemeToggleRaw>) {
  const controller = initThemeToggleRaw(...args);
  if (controller) controllers.push(controller);
  return controller;
}

function setupHead() {
  document.head.innerHTML = `
    <meta name="theme-color" media="(prefers-color-scheme: light)" content="${THEME_COLORS.light}" />
    <meta name="theme-color" media="(prefers-color-scheme: dark)" content="${THEME_COLORS.dark}" />
  `;
}

function metaColors(): string[] {
  return [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map(
    (m) => m.content,
  );
}

function makeButton(): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  document.body.appendChild(button);
  return button;
}

function throwingStorage(): Storage {
  return {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
    removeItem: () => {
      throw new Error("blocked");
    },
    clear: () => {},
    key: () => null,
    length: 0,
  };
}

function runBootScript() {
  // Same execution model as the inline <script> in <head>.
  new Function(THEME_BOOT_SCRIPT)();
}

beforeEach(() => {
  localStorage.clear();
  root().className = "";
  setupHead();
  document.body.innerHTML = "";
});

afterEach(() => {
  controllers.splice(0).forEach((c) => c.destroy());
  vi.restoreAllMocks();
});

describe("parseTheme", () => {
  it.each(["light", "dark", "system"])("accepts %s", (value) => {
    expect(parseTheme(value)).toBe(value);
  });

  it.each([null, undefined, "", "DARK", "blue", " light", 1, {}])(
    "falls back to system for %p",
    (value) => {
      expect(parseTheme(value)).toBe("system");
    },
  );
});

describe("nextTheme", () => {
  it("cycles system -> light -> dark -> system", () => {
    expect(nextTheme("system")).toBe("light");
    expect(nextTheme("light")).toBe("dark");
    expect(nextTheme("dark")).toBe("system");
  });
});

describe("storage", () => {
  it("reads system when nothing is stored", () => {
    expect(readStoredTheme()).toBe("system");
  });

  it("reads system when the stored value is garbage", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "neon");
    expect(readStoredTheme()).toBe("system");
  });

  it("reads system when storage throws (privacy mode)", () => {
    expect(readStoredTheme(throwingStorage())).toBe("system");
  });

  it("stores forced modes and removes the key for system", () => {
    writeStoredTheme("dark");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    writeStoredTheme("system");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it("does not throw when storage throws", () => {
    expect(() => writeStoredTheme("light", throwingStorage())).not.toThrow();
  });
});

describe("applyTheme", () => {
  it("dark adds only the dark class and paints both meta colours dark", () => {
    root().classList.add("light");
    applyTheme("dark");
    expect(root().classList.contains("dark")).toBe(true);
    expect(root().classList.contains("light")).toBe(false);
    expect(metaColors()).toEqual([THEME_COLORS.dark, THEME_COLORS.dark]);
  });

  it("light adds only the light class and paints both meta colours light", () => {
    root().classList.add("dark");
    applyTheme("light");
    expect(root().classList.contains("light")).toBe(true);
    expect(root().classList.contains("dark")).toBe(false);
    expect(metaColors()).toEqual([THEME_COLORS.light, THEME_COLORS.light]);
  });

  it("system removes both classes and restores the per-scheme meta colours", () => {
    applyTheme("dark");
    applyTheme("system");
    expect(root().classList.contains("dark")).toBe(false);
    expect(root().classList.contains("light")).toBe(false);
    expect(metaColors()).toEqual([THEME_COLORS.light, THEME_COLORS.dark]);
  });

  it("keeps unrelated classes on <html>", () => {
    root().classList.add("keep-me");
    applyTheme("dark");
    applyTheme("system");
    expect(root().classList.contains("keep-me")).toBe(true);
  });
});

describe("THEME_BOOT_SCRIPT", () => {
  it.each<ThemeMode>(["light", "dark"])(
    "applies the stored %s mode exactly like applyTheme",
    (mode) => {
      localStorage.setItem(THEME_STORAGE_KEY, mode);
      runBootScript();
      const bootClasses = root().className;
      const bootMeta = metaColors();

      root().className = "";
      setupHead();
      applyTheme(mode);
      expect(bootClasses).toBe(root().className);
      expect(bootMeta).toEqual(metaColors());
    },
  );

  it.each(["neon", "system", "DARK", "dark; alert(1)"])(
    "leaves the page on the system theme for stored value %p",
    (value) => {
    localStorage.setItem(THEME_STORAGE_KEY, value);
    runBootScript();
    expect(root().className).toBe("");
    expect(metaColors()).toEqual([THEME_COLORS.light, THEME_COLORS.dark]);
    },
  );

  it("does not throw when localStorage is blocked", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() => runBootScript()).not.toThrow();
    expect(root().className).toBe("");
  });
});

describe("initThemeToggle", () => {
  it("starts from the stored mode and describes the next one", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    const button = makeButton();
    initThemeToggle(button);
    expect(root().classList.contains("dark")).toBe(true);
    expect(button.dataset.theme).toBe("dark");
    expect(button.getAttribute("aria-label")).toBe("Tema: oscuro. Cambiar a sistema");
    expect(button.title).toBe(button.getAttribute("aria-label"));
  });

  it("cycles, persists and applies on every click", () => {
    const button = makeButton();
    initThemeToggle(button);
    expect(button.dataset.theme).toBe("system");
    expect(button.getAttribute("aria-label")).toBe("Tema: sistema. Cambiar a claro");

    button.click();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(root().classList.contains("light")).toBe(true);
    expect(button.getAttribute("aria-label")).toBe("Tema: claro. Cambiar a oscuro");

    button.click();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(root().classList.contains("dark")).toBe(true);
    expect(root().classList.contains("light")).toBe(false);

    button.click();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(root().classList.contains("dark")).toBe(false);
    expect(root().classList.contains("light")).toBe(false);
    expect(button.dataset.theme).toBe("system");
  });

  it("binds once: a second init returns null and a click advances one step", () => {
    const button = makeButton();
    expect(initThemeToggle(button)).not.toBeNull();
    expect(initThemeToggle(button)).toBeNull();
    button.click();
    expect(button.dataset.theme).toBe("light");
  });

  it("still toggles for the session when storage is blocked", () => {
    const button = makeButton();
    initThemeToggle(button, { storage: throwingStorage() });
    button.click();
    expect(button.dataset.theme).toBe("light");
    expect(root().classList.contains("light")).toBe(true);
  });

  it("follows a change made in another tab", () => {
    const button = makeButton();
    initThemeToggle(button);
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    window.dispatchEvent(
      new StorageEvent("storage", { key: THEME_STORAGE_KEY, newValue: "dark" }),
    );
    expect(button.dataset.theme).toBe("dark");
    expect(root().classList.contains("dark")).toBe(true);

    window.dispatchEvent(new StorageEvent("storage", { key: THEME_STORAGE_KEY, newValue: null }));
    expect(button.dataset.theme).toBe("system");
    expect(root().classList.contains("dark")).toBe(false);
  });

  it("ignores storage events for other keys", () => {
    const button = makeButton();
    initThemeToggle(button);
    window.dispatchEvent(new StorageEvent("storage", { key: "other", newValue: "dark" }));
    expect(button.dataset.theme).toBe("system");
  });

  it("destroy stops listening to clicks and other tabs", () => {
    const button = makeButton();
    const controller = initThemeToggle(button)!;
    controller.destroy();
    button.click();
    window.dispatchEvent(
      new StorageEvent("storage", { key: THEME_STORAGE_KEY, newValue: "dark" }),
    );
    expect(button.dataset.theme).toBe("system");
    expect(root().className).toBe("");
  });
});
