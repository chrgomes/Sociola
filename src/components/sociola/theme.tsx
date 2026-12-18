import { useLayoutEffect } from "react";
import { Moon, Sun } from "lucide-react";
import { savedTheme, setDark, toggleTheme, useDark } from "@/lib/theme";

export function ThemeFollow() {
  useLayoutEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const saved = savedTheme();
      setDark(saved ? saved === "dark" : media.matches);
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
