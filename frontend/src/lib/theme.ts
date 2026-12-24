export type ThemeMode = "system" | "light" | "dark";

export const THEME_STORAGE_KEY = "theme";

/** Browser UI colours; they match --background in globals.css. */
export const THEME_COLORS = {
  light: "#f2f6f8",
  dark: "#0e1318",
} as const;

const CYCLE: readonly ThemeMode[] = ["system", "light", "dark"];

const LABELS: Record<ThemeMode, string> = {
  system: "sistema",
  light: "claro",
  dark: "oscuro",
};

export function parseTheme(value: unknown): ThemeMode {
  return value === "light" || value === "dark" || value === "system" ? value : "system";
}

export function nextTheme(mode: ThemeMode): ThemeMode {
  return CYCLE[(CYCLE.indexOf(mode) + 1) % CYCLE.length];
}

function defaultStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readStoredTheme(storage: Storage | null = defaultStorage()): ThemeMode {
  try {
    return parseTheme(storage?.getItem(THEME_STORAGE_KEY));
  } catch {
    return "system";
  }
}

/** "system" is stored as the absence of a choice. Storage failures are ignored. */
export function writeStoredTheme(mode: ThemeMode, storage: Storage | null = defaultStorage()): void {
  try {
    if (mode === "system") {
      storage?.removeItem(THEME_STORAGE_KEY);
    } else {
      storage?.setItem(THEME_STORAGE_KEY, mode);
    }
  } catch {
    // Private mode or blocked storage: the choice lasts for this page only.
  }
}

/**
 * Force light or dark with a class on <html>; "system" removes both so the
 * prefers-color-scheme rules in globals.css decide. The theme-color metas
 * follow the same choice so the mobile browser bar matches the page.
 */
export function applyTheme(mode: ThemeMode, doc: Document = document): void {
  const root = doc.documentElement;
  root.classList.remove("light", "dark");
  if (mode !== "system") root.classList.add(mode);

  doc.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
    if (mode !== "system") {
      meta.content = THEME_COLORS[mode];
    } else {
      const isDarkMeta = (meta.getAttribute("media") ?? "").includes("dark");
      meta.content = isDarkMeta ? THEME_COLORS.dark : THEME_COLORS.light;
    }
  });
}

/**
 * Inline script for <head>: applies a stored forced theme before first paint
 * so the page never flashes the wrong theme. Must stay dependency free.
 */
export const THEME_BOOT_SCRIPT = `(function(){try{var t=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)});if(t!=="light"&&t!=="dark")return;var c=${JSON.stringify(
  THEME_COLORS,
)}[t];document.documentElement.classList.remove("light","dark");document.documentElement.classList.add(t);var m=document.querySelectorAll('meta[name="theme-color"]');for(var i=0;i<m.length;i++)m[i].setAttribute("content",c);}catch(e){}})();`;

export interface ThemeToggleOptions {
  storage?: Storage | null;
}

export interface ThemeToggleController {
  getMode: () => ThemeMode;
  setMode: (mode: ThemeMode) => void;
  destroy: () => void;
}

/**
 * Wire a button that cycles system -> light -> dark. Exposes the current mode
 * as data-theme (for the icons) and an aria-label naming the next mode.
 * Returns null if the button is already bound (Astro HMR double execution).
 */
export function initThemeToggle(
  button: HTMLButtonElement,
  { storage = defaultStorage() }: ThemeToggleOptions = {},
): ThemeToggleController | null {
  if (button.dataset.themeBound) return null;
  button.dataset.themeBound = "true";

  let mode = readStoredTheme(storage);

  const render = () => {
    applyTheme(mode);
    const label = `Tema: ${LABELS[mode]}. Cambiar a ${LABELS[nextTheme(mode)]}`;
    button.dataset.theme = mode;
    button.setAttribute("aria-label", label);
    button.title = label;
  };

  const setMode = (next: ThemeMode) => {
    mode = next;
    writeStoredTheme(mode, storage);
    render();
  };

  const onClick = () => setMode(nextTheme(mode));

  const onStorage = (event: StorageEvent) => {
    if (event.key !== THEME_STORAGE_KEY) return;
    mode = parseTheme(event.newValue);
    render();
  };

  button.addEventListener("click", onClick);
  window.addEventListener("storage", onStorage);
  render();

  return {
    getMode: () => mode,
    setMode,
    destroy: () => {
      button.removeEventListener("click", onClick);
      window.removeEventListener("storage", onStorage);
      delete button.dataset.themeBound;
    },
  };
}
