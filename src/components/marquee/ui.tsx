import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useRouter } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { STATUS_LABEL } from "@/lib/marquee/domain";

export function BackButton({ className = "" }: { className?: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      className={cn("grid size-11 shrink-0 place-items-center rounded-lg", className)}
      aria-label="Back"
      onClick={() => {
        const state = window.history.state as { __grokPreviewBridgeRoot?: boolean } | null;
        const atStart = Boolean(state && state.__grokPreviewBridgeRoot) || window.history.length <= 1;
        if (atStart) {
          if (window.location.pathname !== "/") void router.navigate({ to: "/" });
          return;
        }
        router.history.back();
      }}
    >
      <ArrowLeft className="size-5" />
    </button>
  );
}

export function cn(...values: ClassValue[]) {
  return twMerge(clsx(values));
}

export const controlClass =
  "min-h-11 w-full rounded-lg border border-line bg-paper px-3 text-sm text-ink placeholder:text-muted";

export function Button({
  variant = "primary",
  className,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "quiet" | "danger" | "ghost" }) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50",
        variant === "primary" && "bg-ink text-paper",
        variant === "quiet" && "border border-line bg-panel text-ink",
        variant === "danger" && "border border-line bg-panel text-bad",
        variant === "ghost" && "bg-transparent text-ink",
        className,
      )}
      {...props}
    />
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1.5 text-sm">
      <span className="font-medium text-muted">{label}</span>
      {children}
    </label>
  );
}

export function PageHeader({
  kicker,
  title,
  lede,
  action,
}: {
  kicker?: string;
  title: string;
  lede?: string;
  action?: ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl">
        {kicker ? <p className="text-xs font-semibold tracking-[0.16em] text-muted uppercase">{kicker}</p> : null}
        <h1 className="font-display text-4xl leading-none tracking-tight">{title}</h1>
        {lede ? <p className="mt-2 text-sm text-pretty text-muted">{lede}</p> : null}
      </div>
      {action}
    </header>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn("rounded-3xl border border-line bg-panel p-4", className)}>{children}</section>;
}

export function Banner({ children }: { children: ReactNode }) {
  return <p className="rounded-2xl border border-line bg-chip px-4 py-3 text-sm text-pretty text-ink">{children}</p>;
}

export function Empty({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="rounded-3xl border border-dashed border-line px-5 py-8">
      <h2 className="font-display text-2xl">{title}</h2>
      <p className="mt-2 max-w-prose text-sm text-pretty text-muted">{body}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function StatusPill({ status, sample }: { status: string; sample?: boolean }) {
  const tone =
    status === "failed" ? "text-bad" : status === "sandbox_recorded" ? "text-warn" : status === "pending_approval" ? "text-ink" : "text-muted";
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("rounded-full bg-chip px-2.5 py-1 text-xs font-medium", tone)}>{STATUS_LABEL[status] ?? status}</span>
      {sample ? <span className="rounded-full bg-chip px-2.5 py-1 text-xs font-medium text-warn">Sample</span> : null}
    </span>
  );
}

export function Logo({ className = "h-9 w-auto" }: { className?: string }) {
  return (
    <>
      <img src="/socialynx-light.png" alt="Sociola" className={`${className} dark:hidden`} />
      <img src="/socialynx-dark.png" alt="" className={`${className} hidden dark:block`} />
    </>
  );
}
