/**
 * Scroll smoothly to the top of the document, or instantly when the user
 * prefers reduced motion.
 */
export function scrollToTop(): void {
  const prefersReducedMotion =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  window.scrollTo({
    top: 0,
    behavior: prefersReducedMotion ? "instant" : "smooth",
  });
}

/**
 * Intercept an unmodified left-click on a home link when already on the same
 * pathname, scrolling to the top instead of triggering a full page reload.
 * Returns true when the click was handled, false when default navigation
 * should proceed.
 */
export function handleHomeLinkClick(
  event: MouseEvent,
  link: HTMLAnchorElement,
  onBeforeScroll?: () => void
): boolean {
  if (
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    event.button !== 0
  ) {
    return false;
  }

  const targetUrl = new URL(link.href, window.location.origin);
  if (targetUrl.pathname !== window.location.pathname) {
    return false;
  }

  event.preventDefault();
  onBeforeScroll?.();
  scrollToTop();
  return true;
}
