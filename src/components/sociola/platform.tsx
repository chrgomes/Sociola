import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useWorkspace, run } from "@/components/sociola/store";
import { Button, Card, Field, PageHeader, controlClass } from "@/components/sociola/ui";
import {
  platformHome,
  setPlatformFlag,
  setPlatformRole,
  deleteLogin,
  setLoginSuspended,
  type PlatformHome,
} from "@/lib/sociola/api";

export function PlatformScreen() {
  const { boot } = useWorkspace();
  const [home, setHome] = useState<PlatformHome | null>(null);
  const [error, setError] = useState("");
  // Each action records its own reason in the platform audit log.
  const [roleReason, setRoleReason] = useState("");
  const [suspendReason, setSuspendReason] = useState("");
  const [deleteReason, setDeleteReason] = useState("");
  const [roleFor, setRoleFor] = useState("");
  const [nextRole, setNextRole] = useState("support");
  const [pause, setPause] = useState("");
  const [deleteEmail, setDeleteEmail] = useState("");
  const [deleteId, setDeleteId] = useState("");
  const [lookup, setLookup] = useState("");

  function load() {
    void platformHome()
      .then((data) => {
        setHome(data);
        setError("");
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "The console could not be opened."));
  }

  useEffect(() => {
    load();
  }, [boot.org.id]);

  if (!boot.platformRole) {
    return <PageHeader kicker="Platform" title="Not available" lede="This login does not have a platform role." />;
  }
  if (error) return <p className="text-sm text-bad">{error}</p>;
  if (!home) return <p className="text-sm text-muted">Loading the console.</p>;

  const can = (permission: string) => home.permissions.includes(permission);

  return (
    <div className="grid gap-4">
      <PageHeader
        kicker="Platform"
        title="Platform Administration"
        lede={`Signed in as ${home.role}. MFA is not connected. Cash collected by a payment provider is not pulled into this console.`}
      />
      <ul className="grid gap-1 text-sm text-muted">
        {home.notes.map((note) => <li key={note}>{note}</li>)}
      </ul>
      <nav className="grid gap-2 sm:grid-cols-2" aria-label="Platform records">
        {[
          { to: "/app/platform/incidents" as const, label: "Incident desk", allow: home.permissions.includes("incidents.manage") },
          { to: "/app/platform/watch" as const, label: "Watch", allow: home.role === "super" },
          { to: "/app/platform/tickets" as const, label: "Ticket desk", allow: home.permissions.includes("tickets.manage") },
          { to: "/app/platform/revenue" as const, label: "Revenue", allow: home.permissions.includes("billing.read") },
          { to: "/app/platform/ai" as const, label: "AI use", allow: home.permissions.includes("audit.read") },
          { to: "/app/platform/health" as const, label: "Flags and health", allow: home.permissions.includes("flags.write") || home.permissions.includes("integrations.read") },
          { to: "/app/platform/backups" as const, label: "Backup view", allow: home.permissions.includes("backups.manage") },
          { to: "/app/platform/data-requests" as const, label: "Data requests", allow: home.permissions.includes("data.manage") },
          { to: "/app/platform/billing" as const, label: "Billing desk", allow: home.permissions.includes("billing.adjust") },
          { to: "/app/platform/network" as const, label: "Network desk", allow: home.permissions.includes("publishing.read") },
        ].filter((item) => item.allow).map((item) => (
          <Link key={item.to} to={item.to} className="rounded-2xl border border-line bg-panel px-4 py-3 text-sm font-medium">{item.label}</Link>
        ))}
      </nav>
      <div className="grid gap-3 sm:grid-cols-4">
        {[
          ["Logins", String(home.metrics.users)],
          ["Workspaces", String(home.metrics.organizations)],
          ["Connected networks", String(home.metrics.connected)],
          ["Sandbox networks", String(home.metrics.sandbox)],
        ].map(([label, value]) => (
          <Card key={label}>
            <p className="text-xs text-muted">{label}</p>
            <p className="mt-1 font-display text-3xl">{value}</p>
            <p className="text-xs text-muted">Live count</p>
          </Card>
        ))}
      </div>
      <Card className="grid gap-2">
        <h2 className="font-medium">Publishing jobs</h2>
        <p className="text-sm text-muted">{home.metrics.jobs.length ? home.metrics.jobs.map((job) => `${job.state} ${job.count}`).join(" · ") : "No jobs yet."}</p>
        <ul className="grid gap-2 text-sm">
          {home.jobs.map((job) => (
            <li key={job.id} className="border-t border-line pt-2">{job.orgName} · {job.provider} · {job.state} · {job.detail}</li>
          ))}
        </ul>
      </Card>
      <Card className="grid gap-3">
        <h2 className="font-medium">Switches</h2>
        <p className="text-sm text-muted">Turning a switch off stops new work. Type PAUSE to confirm. Existing posts are not sent again.</p>
        {home.flags.map((item) => (
          <div key={item.key} className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 text-sm">
            <span>{item.key} · {item.enabled ? "On" : "Off"}</span>
            {item.enabled ? (
              <Button variant="danger" onClick={() => void run(() => setPlatformFlag({ data: { key: item.key, enabled: false, confirm: pause } }), async () => { setPause(""); load(); })}>Turn off</Button>
            ) : (
              <Button variant="quiet" onClick={() => void run(() => setPlatformFlag({ data: { key: item.key, enabled: true, confirm: "" } }), async () => { load(); })}>Turn on</Button>
            )}
          </div>
        ))}
        <Field label="Type PAUSE to turn a switch off"><input className={controlClass} value={pause} onChange={(event) => setPause(event.target.value)} /></Field>
      </Card>
      {can("roles.assign") ? (
        <Card className="grid gap-3">
          <h2 className="font-medium">Platform role</h2>
          <p className="text-sm text-muted">You cannot change your own role. Only a super admin can grant super admin.</p>
          <Field label="Login">
            <select className={controlClass} value={roleFor} onChange={(event) => setRoleFor(event.target.value)}>
              <option value="">Choose</option>
              {home.users.map((user) => <option key={user.id} value={user.id}>{user.email}</option>)}
            </select>
          </Field>
          <Field label="Role">
            <select className={controlClass} value={nextRole} onChange={(event) => setNextRole(event.target.value)}>
              {["none", "support", "operations", "security", "billing", "integration", "super"].map((role) => <option key={role} value={role}>{role}</option>)}
            </select>
          </Field>
          <Field label="Reason"><input className={controlClass} value={roleReason} onChange={(event) => setRoleReason(event.target.value)} placeholder="At least 8 characters, kept in the audit log" /></Field>
          <Button onClick={() => void run(() => setPlatformRole({ data: { userId: roleFor, role: nextRole, reason: roleReason } }), async () => { load(); setRoleReason(""); })}>Save role</Button>
        </Card>
      ) : null}
      {can("users.write") ? (
        <Card className="grid gap-3">
          <h2 className="font-medium">Account access</h2>
          <p className="text-sm text-muted">Suspension signs the person out and blocks the desk. It does not delete their work. The last super admin cannot be suspended. The list is the first 80 logins by email.</p>
          <Field label="Reason"><input className={controlClass} value={suspendReason} onChange={(event) => setSuspendReason(event.target.value)} placeholder="At least 8 characters, kept in the audit log" /></Field>
          <Field label="Search"><input className={controlClass} value={lookup} onChange={(event) => setLookup(event.target.value)} placeholder="Email, name, or id" /></Field>
          <ul className="grid gap-2 text-sm">
            {home.users.filter((user) => `${user.email} ${user.name} ${user.id}`.toLowerCase().includes(lookup.trim().toLowerCase())).map((user) => (
              <li key={user.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
                <span>{user.email} · {user.platformRole ?? "member"} · {user.workspaces} workspace{user.workspaces === 1 ? "" : "s"} · {user.suspended ? "Suspended" : "Active"}</span>
                <Button
                  variant={user.suspended ? "quiet" : "danger"}
                  onClick={() => void run(() => setLoginSuspended({ data: { userId: user.id, suspended: !user.suspended, reason: suspendReason } }), async () => { load(); setSuspendReason(""); })}
                >{user.suspended ? "Reactivate" : "Suspend"}</Button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      {can("users.delete") ? (
        <Card className="grid gap-3">
          <h2 className="font-medium">Delete a login</h2>
          <Field label="Login">
            <select className={controlClass} value={deleteId} onChange={(event) => setDeleteId(event.target.value)}>
              <option value="">Choose</option>
              {home.users.map((user) => <option key={user.id} value={user.id}>{user.email}</option>)}
            </select>
          </Field>
          <Field label="Type the email"><input className={controlClass} value={deleteEmail} onChange={(event) => setDeleteEmail(event.target.value)} /></Field>
          <Field label="Reason"><input className={controlClass} value={deleteReason} onChange={(event) => setDeleteReason(event.target.value)} placeholder="At least 8 characters, kept in the audit log" /></Field>
          <Button variant="danger" onClick={() => void run(() => deleteLogin({ data: { userId: deleteId, reason: deleteReason, confirmEmail: deleteEmail } }), async () => { load(); setDeleteReason(""); })}>Delete login</Button>
        </Card>
      ) : null}
      <Card className="grid gap-2">
        <h2 className="font-medium">Audit</h2>
        <ul className="grid gap-2 text-sm">
          {home.audit.length === 0 ? <li className="text-muted">No platform audit rows yet.</li> : null}
          {home.audit.map((row) => (
            <li key={row.id} className="border-t border-line pt-2">{row.createdAt} · {row.actor} · {row.action} · {row.target} · {row.reason} · {row.result}</li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
