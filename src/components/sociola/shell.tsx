import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  BarChart3,
  Bell,
  CalendarDays,
  CheckCheck,
  CreditCard,
  Flag,
  GitBranch,
  Image,
  Inbox,
  LayoutDashboard,
  Link2,
  Menu,
  PenLine,
  Radio,
  Settings,
  Shield,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { UserButton } from "@/lib/auth/gates";
import { markNotificationsRead } from "@/lib/sociola/api";
import { run, useWorkspace } from "@/components/sociola/store";
import { BackButton, Logo } from "@/components/sociola/ui";
import { ThemeToggle } from "@/components/sociola/theme";

const NAV = [
  { to: "/app", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { to: "/app/calendar", label: "Calendar", icon: CalendarDays },
  { to: "/app/compose", label: "Create", icon: PenLine },
  { to: "/app/studio", label: "Studio", icon: Sparkles },
  { to: "/app/library", label: "Library", icon: Image },
  { to: "/app/inbox", label: "Inbox", icon: Inbox },
  { to: "/app/analytics", label: "Analytics", icon: BarChart3 },
  { to: "/app/campaigns", label: "Campaigns", icon: Flag },
  { to: "/app/listening", label: "Listening", icon: Radio },
  { to: "/app/automations", label: "Automations", icon: GitBranch },
  { to: "/app/approvals", label: "Approvals", icon: CheckCheck },
  { to: "/app/accounts", label: "Accounts", icon: Link2 },
  { to: "/app/team", label: "Team", icon: Users },
  { to: "/app/billing", label: "Billing", icon: CreditCard },
  { to: "/app/settings", label: "Settings", icon: Settings },
] as const;

function NavLink({ to, label, icon: Icon, exact }: { to: (typeof NAV)[number]["to"]; label: string; icon: typeof Inbox; exact?: boolean }) {
  return (
    <Link
      to={to}
      activeOptions={{ exact: Boolean(exact) }}
      className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm text-muted data-[status=active]:bg-chip data-[status=active]:font-medium data-[status=active]:text-ink"
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      {label}
    </Link>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { boot, reload, chooseOrg } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState(false);
  const unread = boot.notifications.filter((item) => !item.read).length;
  const pending = boot.posts.filter((post) => post.status === "pending_approval").length;

  const links = (
    <nav className="grid gap-0.5" aria-label="Workspace">
      {boot.platformRole === "super" ? null : NAV.map((item) => (
        <NavLink key={item.to} {...item} />
      ))}
      {boot.platformRole ? (
        <>
          <Link to="/app/platform" className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm text-muted data-[status=active]:bg-chip data-[status=active]:font-medium data-[status=active]:text-ink">
            <Shield className="size-4 shrink-0" aria-hidden />
            Platform
          </Link>
          {[
            { to: "/app/platform/incidents" as const, label: "Incident desk", roles: ["super", "operations"] },
            { to: "/app/platform/watch" as const, label: "Watch", roles: ["super"] },
            { to: "/app/platform/tickets" as const, label: "Ticket desk", roles: ["super", "support"] },
            { to: "/app/platform/revenue" as const, label: "Revenue", roles: ["super", "billing"] },
            { to: "/app/platform/ai" as const, label: "AI use", roles: ["super", "operations", "security"] },
            { to: "/app/platform/health" as const, label: "Flags and health", roles: ["super", "operations", "integration"] },
            { to: "/app/platform/backups" as const, label: "Backup view", roles: ["super", "operations"] },
            { to: "/app/platform/data-requests" as const, label: "Data requests", roles: ["super", "security"] },
            { to: "/app/platform/billing" as const, label: "Billing desk", roles: ["super", "billing"] },
            { to: "/app/platform/network" as const, label: "Network desk", roles: ["super", "operations", "integration"] },
          ].filter((item) => item.roles.includes(boot.platformRole ?? "")).map((item) => (
            <Link key={item.to} to={item.to} className="flex min-h-11 items-center rounded-lg px-3 pl-8 text-sm text-muted data-[status=active]:bg-chip data-[status=active]:font-medium data-[status=active]:text-ink">{item.label}</Link>
          ))}
        </>
      ) : null}
    </nav>
  );

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-3 focus:rounded-lg focus:bg-ink focus:px-3 focus:py-2 focus:text-paper">
        Skip to content
      </a>
      <div className="md:grid md:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="no-print sticky top-0 hidden h-dvh flex-col border-r border-line bg-paper px-3 py-4 md:flex">
          <Link to={boot.platformRole === "super" ? "/app/platform" : "/app"} className="mb-6 block px-2">
            <Logo className="h-12 w-auto md:h-16" />
          </Link>
          <div className="min-h-0 flex-1 overflow-y-auto">{links}</div>
          <div className="mt-3 border-t border-line pt-3">
            <UserButton />
          </div>
        </aside>
        <div className="min-w-0">
          <header className="no-print sticky top-0 z-20 flex items-center gap-2 border-b border-line bg-paper/95 px-4 py-3 backdrop-blur-sm">
            <BackButton />
            <button type="button" className="grid size-11 place-items-center rounded-lg md:hidden" aria-label="Open menu" onClick={() => setOpen(true)}>
              <Menu className="size-5" />
            </button>
            <label className="min-w-0 flex-1 text-sm">
              <span className="sr-only">Workspace</span>
              <select
                className="w-full max-w-xs truncate bg-transparent font-medium"
                value={boot.org.id}
                onChange={(event) => chooseOrg(event.target.value)}
              >
                {boot.orgs.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="grid size-11 place-items-center rounded-lg" aria-label="Notifications" onClick={() => setNotes((value) => !value)}>
              <Bell className="size-5" />
              {unread > 0 ? <span className="sr-only">{unread} unread</span> : null}
            </button>
            <ThemeToggle />
          </header>
          {boot.support ? (
            <p className="border-b border-line bg-chip px-4 py-2 text-sm">
              Support session for {boot.support.orgName}. Read only. Reason: {boot.support.reason}. Ends {boot.support.expiresAt}.
            </p>
          ) : null}
          {notes ? (
            <div className="no-print border-b border-line bg-panel px-4 py-3">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-medium">Notifications</p>
                <button
                  type="button"
                  className="text-sm text-muted"
                  onClick={() => void run(() => markNotificationsRead({ data: { orgId: boot.org.id } }), reload)}
                >
                  Mark read
                </button>
              </div>
              {boot.notifications.length === 0 ? <p className="text-sm text-muted">Nothing new.</p> : null}
              <ul className="grid gap-2">
                {boot.notifications.map((item) => (
                  <li key={item.id} className="text-sm">
                    <span className="font-medium">{item.title}</span>
                    <span className="text-muted"> · {item.body}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {boot.org.suspended ? (
            <p className="border-b border-line bg-chip px-4 py-2 text-sm">This workspace is paused. Publishing and edits are blocked until an owner resumes it.</p>
          ) : null}
          <main id="main" className="mx-auto w-full max-w-6xl px-4 py-6 pb-28 md:px-8 md:pb-10">
            {children}
          </main>
        </div>
      </div>
      <nav className="no-print fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-line bg-paper pb-[env(safe-area-inset-bottom)] md:hidden" aria-label="Primary">
        {[
          NAV[0],
          NAV[1],
          NAV[2],
          NAV[5],
        ].map((item) => (
          <Link
            key={item.to}
            to={item.to}
            activeOptions={{ exact: item.to === "/app" }}
            className="grid min-h-14 place-items-center text-[11px] text-muted data-[status=active]:text-ink"
          >
            <item.icon className="size-5" aria-hidden />
            {item.label}
          </Link>
        ))}
        <button type="button" className="grid min-h-14 place-items-center text-[11px] text-muted" onClick={() => setOpen(true)}>
          <Menu className="size-5" aria-hidden />
          More
          {pending > 0 ? <span className="sr-only">{pending} waiting for approval</span> : null}
        </button>
      </nav>
      {open ? (
        <div className="no-print fixed inset-0 z-40 md:hidden">
          <button type="button" className="absolute inset-0 bg-ink/40" aria-label="Close menu" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex w-[min(100%,20rem)] flex-col bg-paper p-4">
            <div className="mb-4 flex items-center justify-between">
              <Logo className="h-12 w-auto md:h-16" />
              <button type="button" className="grid size-11 place-items-center" aria-label="Close" onClick={() => setOpen(false)}>
                <X className="size-5" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto" onClick={() => setOpen(false)}>
              {links}
            </div>
            <p className="mt-3 text-xs text-muted">{boot.role}</p>
            <div className="mt-2">
              <UserButton />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
