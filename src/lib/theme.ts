import { useSyncExternalStore } from "react";

const THEME_KEY = "sociola-theme";

let themeDark = true;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

/** The theme the person chose, or `null` to follow the system. */
export function savedTheme(): "dark" | "light" | null {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    /* storage unavailable */
  }
  return null;
}

/** Show the dark or light theme now, without saving a choice. */
export function setDark(dark: boolean) {
  themeDark = dark;
  if (typeof document !== "undefined") document.documentElement.classList.toggle("dark", dark);
  emit();
}

export function useDark() {
  return useSyncExternalStore(
    (onStoreChange) => {
      listeners.add(onStoreChange);
      return () => listeners.delete(onStoreChange);
    },
    () => themeDark,
    () => true,
  );
}

/** Switch theme and remember the choice. */
export function toggleTheme() {
  const next = typeof document !== "undefined" ? !document.documentElement.classList.contains("dark") : !themeDark;
  setDark(next);
  try {
    localStorage.setItem(THEME_KEY, next ? "dark" : "light");
  } catch {
    /* storage unavailable */
  }
}
