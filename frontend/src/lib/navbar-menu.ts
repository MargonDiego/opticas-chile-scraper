import { createScrollLockController } from "./scroll-lock";
import { handleHomeLinkClick } from "./scroll-to-top";

export interface NavbarMenuElements {
  button: HTMLButtonElement;
  panel: HTMLElement;
  iconMenu: SVGElement;
  iconClose: SVGElement;
  homeLink?: HTMLAnchorElement | null;
}

export interface NavbarMenuController {
  setOpen: (open: boolean) => void;
  isOpen: () => boolean;
  destroy: () => void;
}

const DESKTOP_MEDIA_QUERY = "(min-width: 1024px)";

/**
 * Wire up the mobile navbar menu with scroll locking and every close path:
 * toggle button, Escape key, link click inside the panel, viewport resize to
 * desktop (>=1024px), and same-page home link click.
 *
 * Returns null if the button is already bound (guards against Astro HMR
 * double-execution).
 */
export function initNavbarMenu({
  button,
  panel,
  iconMenu,
  iconClose,
  homeLink,
}: NavbarMenuElements): NavbarMenuController | null {
  if (button.dataset.bound) {
    return null;
  }
  button.dataset.bound = "true";

  const scrollLock = createScrollLockController();

  const isOpen = (): boolean => button.getAttribute("aria-expanded") === "true";

  const setOpen = (open: boolean): void => {
    button.setAttribute("aria-expanded", String(open));
    button.setAttribute("aria-label", open ? "Cerrar menú" : "Abrir menú");
    panel.classList.toggle("hidden", !open);
    iconMenu.classList.toggle("hidden", open);
    iconClose.classList.toggle("hidden", !open);
    scrollLock.setLocked(open);
  };

  const handleDesktopChange = (event: MediaQueryListEvent): void => {
    if (event.matches && isOpen()) {
      setOpen(false);
    }
  };

  const handleButtonClick = (): void => {
    setOpen(!isOpen());
  };

  const handlePanelClick = (event: Event): void => {
    const target = event.target;
    if (target instanceof Element && target.closest("a")) {
      setOpen(false);
    }
  };

  const handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape" && isOpen()) {
      setOpen(false);
      button.focus();
    }
  };

  const handleHomeClick = (event: MouseEvent): void => {
    if (!homeLink) return;
    handleHomeLinkClick(event, homeLink, () => {
      if (isOpen()) setOpen(false);
    });
  };

  const desktopMql =
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(DESKTOP_MEDIA_QUERY)
      : null;

  desktopMql?.addEventListener("change", handleDesktopChange);
  button.addEventListener("click", handleButtonClick);
  panel.addEventListener("click", handlePanelClick);
  document.addEventListener("keydown", handleKeyDown);

  let boundHomeLink = false;
  if (homeLink && !homeLink.dataset.bound) {
    homeLink.dataset.bound = "true";
    homeLink.addEventListener("click", handleHomeClick);
    boundHomeLink = true;
  }

  const destroy = (): void => {
    desktopMql?.removeEventListener("change", handleDesktopChange);
    button.removeEventListener("click", handleButtonClick);
    panel.removeEventListener("click", handlePanelClick);
    document.removeEventListener("keydown", handleKeyDown);
    if (boundHomeLink && homeLink) {
      homeLink.removeEventListener("click", handleHomeClick);
      delete homeLink.dataset.bound;
    }
    delete button.dataset.bound;
    scrollLock.release();
  };

  return { setOpen, isOpen, destroy };
}
