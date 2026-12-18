import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { Link, useRouter } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import { ThemeToggle } from "@/components/sociola/theme";
import { BackButton, Logo } from "@/components/sociola/ui";

const FALLBACK_MESSAGE = "An unexpected error occurred. Try reloading the page.";

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return FALLBACK_MESSAGE;
}

export function AppErrorComponent({ error }: ErrorComponentProps) {
  return (
    <main
      className={
        "flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center " +
        "bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50"
      }
    >
      <span className="text-red-500" aria-hidden="true">
        <TriangleAlert className="size-10" strokeWidth={2} />
      </span>
      <h1 className="text-lg font-semibold">Something went wrong</h1>
      <p className="max-w-md text-sm break-words text-zinc-500 dark:text-zinc-400">
        {errorMessage(error)}
      </p>
    </main>
  );
}

export function NotFoundComponent() {
  const router = useRouter();
  const [seconds, setSeconds] = useState(4);
  const left = useRef(false);

  function leave() {
    if (left.current) return;
    left.current = true;
    if (window.history.length > 1) router.history.back();
    else void router.navigate({ to: "/" });
  }
  // The countdown calls the latest `leave` without restarting when it changes.
  const leaveWhenDue = useEffectEvent(leave);

  useEffect(() => {
    if (seconds <= 0) {
      leaveWhenDue();
      return;
    }
    const timer = window.setTimeout(() => setSeconds((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [seconds]);

  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden bg-paper px-5 text-ink">
      <p aria-hidden="true" className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 font-display text-[9rem] leading-none text-ink/[0.06] select-none md:text-[16rem]">
        404
      </p>
      <BackButton className="absolute top-3 left-3" />
      <section className="relative w-full max-w-md rounded-3xl border border-line bg-panel px-6 py-8 shadow-[0_24px_80px_-32px_rgba(0,0,0,0.45)]">
        <div className="flex items-center justify-between gap-3">
          <Logo className="h-8 w-auto" />
          <ThemeToggle />
        </div>
        <p className="mt-8 text-xs font-semibold tracking-[0.16em] text-muted uppercase">Missing page</p>
        <h1 className="mt-2 font-display text-5xl leading-none">This page is not on the desk.</h1>
        <p className="mt-4 text-sm text-pretty text-muted">
          The address does not match a Sociola page. You will go back to the previous page, or home, in {seconds} {seconds === 1 ? "second" : "seconds"}.
        </p>
        <div className="mt-6 h-1 overflow-hidden rounded-full bg-chip">
          <div className="h-full rounded-full bg-ink transition-all duration-1000" style={{ width: `${(seconds / 4) * 100}%` }} />
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          <button type="button" className="inline-flex min-h-11 items-center justify-center rounded-lg bg-ink px-4 text-sm font-medium text-paper" onClick={leave}>
            Go back
          </button>
          <Link to="/" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-line bg-paper px-4 text-sm font-medium">
            Home
          </Link>
        </div>
      </section>
    </main>
  );
}
