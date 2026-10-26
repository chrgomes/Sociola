import { useLayoutEffect, useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";

const THEME_KEY = "marquee-theme";

let themeDark = true;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function savedTheme(): "dark" | "light" | null {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    /* storage unavailable */
  }
  return null;
}

export function systemIsDark() {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function remember(dark: boolean) {
  themeDark = dark;
  if (typeof document !== "undefined") document.documentElement.classList.toggle("dark", dark);
  emit();
}

export function applyTheme(dark: boolean) {
  remember(dark);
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

export function toggleTheme() {
  const next = typeof document !== "undefined" ? !document.documentElement.classList.contains("dark") : !themeDark;
  remember(next);
  try {
    localStorage.setItem(THEME_KEY, next ? "dark" : "light");
  } catch {
    /* storage unavailable */
  }
}

export function ThemeFollow() {
  useLayoutEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const saved = savedTheme();
      remember(saved ? saved === "dark" : media.matches);
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);
  return null;
}

export function ThemeToggle({ className = "" }: { className?: string }) {
  const dark = useDark();
  return (
    <button
      type="button"
      className={`grid size-11 shrink-0 place-items-center rounded-lg ${className}`}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      aria-pressed={dark}
      onClick={toggleTheme}
    >
      <Sun className="size-5 dark:hidden" />
      <Moon className="hidden size-5 dark:block" />
    </button>
  );
}
