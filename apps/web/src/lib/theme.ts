export type Theme = "dark" | "light";

const KEY = "theme";

/** Runs inline in <head> before paint: saved choice, else the system setting. Keep it tiny and dependency-free. */
export const themeInitScript = `try{document.documentElement.dataset.theme=localStorage.getItem('${KEY}')||(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark')}catch(e){document.documentElement.dataset.theme='dark'}`;

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  // canvas visuals (globe) and anything drawn in JS repaint on this
  window.dispatchEvent(new Event("themechange"));
}

/**
 * Switch theme with a circle reveal from the click point (View Transitions, 550ms).
 * Instant when reduced motion is on or the browser has no View Transitions.
 */
export function setTheme(theme: Theme, from?: { x: number; y: number }, save = true) {
  if (save) localStorage.setItem(KEY, theme);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!from || reduce || !document.startViewTransition) {
    apply(theme);
    return;
  }
  const { x, y } = from;
  const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  document.startViewTransition(() => apply(theme)).ready.then(() => {
    document.documentElement.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
      { duration: 550, easing: "cubic-bezier(.65,0,.35,1)", pseudoElement: "::view-transition-new(root)" },
    );
  });
}

/** Follow system changes until the user picks a theme. Returns an unsubscribe function. */
export function followSystemTheme(): () => void {
  const mq = matchMedia("(prefers-color-scheme: light)");
  const on = (e: MediaQueryListEvent) => {
    if (!localStorage.getItem(KEY)) setTheme(e.matches ? "light" : "dark", undefined, false);
  };
  mq.addEventListener("change", on);
  return () => mq.removeEventListener("change", on);
}
