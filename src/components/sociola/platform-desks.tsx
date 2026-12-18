import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useWorkspace } from "@/components/sociola/store";
import { Button, Card, Field, PageHeader, controlClass } from "@/components/sociola/ui";
import { endSupport, listBillingNotes, listPlatformOrgs, listPlatformPublishJobs, recordAdjustment, startSupport } from "@/lib/sociola/api";
import {
  listBackups,
  listDataRequests,
  listIncidents,
  listTickets,
  saveBackup,
  saveDataRequest,
  saveIncident,
  saveTicket,
  updateDataRequest,
  updateIncident,
  updateTicket,
} from "@/lib/sociola/platform-ops";
import { listNoticeOrgs, platformDeleteWorkspace, platformExport, retentionReport, saveRetention, sendCustomerNotice } from "@/lib/sociola/platform-control";

function useRows<T>(key: string, load: () => Promise<T>) {
  return useQuery({ queryKey: [key], queryFn: load });
}

export function DeskFrame({ title, lede, children }: { title: string; lede: string; children: ReactNode }) {
  return (
    <div className="grid gap-4">
      <PageHeader kicker="Platform" title={title} lede={lede} />
      <Link to="/app/platform" className="text-sm font-medium">Back to Platform</Link>
      {children}
    </div>
  );
}

export function Gate({ error, loading }: { error: unknown; loading: boolean }) {
  if (loading) return <p className="text-sm text-muted">Loading.</p>;
  if (error) return <p className="text-sm text-bad">{error instanceof Error ? error.message : "This desk could not be opened."}</p>;
  return null;
}

function matches(query: string, parts: Array<string | null | undefined>) {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return parts.join(" ").toLowerCase().includes(needle);
}

function Filters({ search, onSearch, children }: { search: string; onSearch: (value: string) => void; children?: ReactNode }) {
  return (
    <Card className="grid gap-3 sm:grid-cols-3">
      <Field label="Search"><input className={controlClass} value={search} onChange={(event) => onSearch(event.target.value)} /></Field>
      {children}
    </Card>
  );
}

export function IncidentDesk() {
  const client = useQueryClient();
  const query = useRows("platform-incidents", () => listIncidents());
  const [title, setTitle] = useState("");
  const [severity, setSeverity] = useState("medium");
  const [ownerName, setOwnerName] = useState("");
  const [detail, setDetail] = useState("");
  const [search, setSearch] = useState("");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const blocked = query.isLoading || query.isError;
  async function reload() {
    await client.invalidateQueries({ queryKey: ["platform-incidents"] });
  }
  return (
    <DeskFrame title="Incident desk" lede="These are records a person writes. This desk does not detect an outage. An incident stays open until someone marks it resolved and adds a note.">
      <Gate error={query.error} loading={query.isLoading} />
      {blocked ? null : (
        <>
          <Card className="grid gap-3">
            <h2 className="font-medium">Open an incident</h2>
            <Field label="Title"><input className={controlClass} value={title} onChange={(event) => setTitle(event.target.value)} /></Field>
            <Field label="Severity">
              <select className={controlClass} value={severity} onChange={(event) => setSeverity(event.target.value)}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </Field>
            <Field label="Owner"><input className={controlClass} value={ownerName} onChange={(event) => setOwnerName(event.target.value)} placeholder="Operations" /></Field>
            <Field label="What is known"><textarea className={`${controlClass} min-h-20 py-3`} value={detail} onChange={(event) => setDetail(event.target.value)} /></Field>
            <Button onClick={() => void saveIncident({ data: { title, severity, ownerName, detail } }).then(async (result) => {
              if (!result.ok) return toast.error(result.error);
              setTitle(""); setDetail("");
              toast.success("Incident opened");
              await reload();
            })}>Open incident</Button>
          </Card>
          <NoticeCard />
          <Filters search={search} onSearch={setSearch}>
            <Field label="Severity">
              <select className={controlClass} value={severityFilter} onChange={(event) => setSeverityFilter(event.target.value)}>
                <option value="all">All</option>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </Field>
            <Field label="Status">
              <select className={controlClass} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="all">All</option>
                <option value="open">Open</option>
                <option value="investigating">Investigating</option>
                <option value="monitoring">Monitoring</option>
                <option value="resolved">Resolved</option>
              </select>
            </Field>
          </Filters>
          {(query.data ?? []).filter((item) => (severityFilter === "all" || item.severity === severityFilter) && (statusFilter === "all" || item.status === statusFilter) && matches(search, [item.title, item.ownerName, item.detail, item.status])).map((item) => <IncidentRow key={item.id} item={item} onDone={reload} />)}
        </>
      )}
    </DeskFrame>
  );
}

function NoticeCard() {
  const orgs = useQuery({ queryKey: ["notice-orgs"], queryFn: () => listNoticeOrgs() });
  const [orgId, setOrgId] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  return (
    <Card className="grid gap-3">
      <h2 className="font-medium">Customer notice</h2>
      <p className="text-sm text-muted">This writes a notification for every active person in the workspace. It does not send email.</p>
      <Field label="Workspace">
        <select className={controlClass} value={orgId} onChange={(event) => setOrgId(event.target.value)}>
          <option value="">Choose</option>
          {(orgs.data ?? []).map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}
        </select>
      </Field>
      <Field label="Title"><input className={controlClass} value={title} onChange={(event) => setTitle(event.target.value)} /></Field>
      <Field label="Message"><textarea className={`${controlClass} min-h-20 py-3`} value={body} onChange={(event) => setBody(event.target.value)} /></Field>
      <Button onClick={() => void sendCustomerNotice({ data: { orgId, title, body } }).then((result) => {
        if (!result.ok) return toast.error(result.error);
        setTitle("");
        setBody("");
        toast.success("Notice saved in the workspace");
      })}>Send notice</Button>
    </Card>
  );
}

function IncidentRow({ item, onDone }: { item: { id: string; title: string; severity: string; status: string; ownerName: string; detail: string }; onDone: () => Promise<void> }) {
  const [status, setStatus] = useState(item.status);
  const [note, setNote] = useState("");
  // When the saved status changes (after a reload), show it.
  const [savedStatus, setSavedStatus] = useState(item.status);
  if (savedStatus !== item.status) {
    setSavedStatus(item.status);
    setStatus(item.status);
  }
  return (
    <Card className="grid gap-3">
      <h2 className="font-medium">{item.title}</h2>
      <p className="text-sm text-muted">{item.severity} · {item.status} · {item.ownerName || "No owner"}</p>
      <p className="text-sm">{item.detail}</p>
      <Field label="Status">
        <select className={controlClass} value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="open">Open</option>
          <option value="investigating">Investigating</option>
          <option value="monitoring">Monitoring</option>
          <option value="resolved">Resolved</option>
        </select>
      </Field>
      <Field label="Note"><input className={controlClass} value={note} onChange={(event) => setNote(event.target.value)} /></Field>
      <Button variant="quiet" onClick={() => void updateIncident({ data: { id: item.id, status, note } }).then(async (result) => {
        if (!result.ok) return toast.error(result.error);
        setNote("");
        await onDone();
      })}>Save update</Button>
    </Card>
  );
}

export function TicketDesk() {
  const client = useQueryClient();
  const query = useRows("platform-tickets", () => listTickets());
  const [title, setTitle] = useState("");
  const [requester, setRequester] = useState("");
  const [priority, setPriority] = useState("normal");
  const [orgId, setOrgId] = useState("");
  const [note, setNote] = useState("");
  const [search, setSearch] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const data = query.data;
  return (
    <DeskFrame title="Ticket desk" lede="A ticket is an internal support record. A support session is read-only, timed, and cannot publish, change billing, or delete. No email is sent from this desk.">
      <Gate error={query.error} loading={query.isLoading} />
      <SupportCard />
      {data ? (
        <>
          <Card className="grid gap-3">
            <h2 className="font-medium">Open a ticket</h2>
            <Field label="Title"><input className={controlClass} value={title} onChange={(event) => setTitle(event.target.value)} /></Field>
            <Field label="Requester email"><input className={controlClass} value={requester} onChange={(event) => setRequester(event.target.value)} /></Field>
            <Field label="Workspace">
              <select className={controlClass} value={orgId} onChange={(event) => setOrgId(event.target.value)}>
                <option value="">None</option>
                {data.organizations.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}
              </select>
            </Field>
            <Field label="Priority">
              <select className={controlClass} value={priority} onChange={(event) => setPriority(event.target.value)}>
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
              </select>
            </Field>
            <Field label="Note"><textarea className={`${controlClass} min-h-20 py-3`} value={note} onChange={(event) => setNote(event.target.value)} /></Field>
            <Button onClick={() => void saveTicket({ data: { title, requester, priority, orgId, note } }).then(async (result) => {
              if (!result.ok) return toast.error(result.error);
              setTitle(""); setRequester(""); setNote("");
              await client.invalidateQueries({ queryKey: ["platform-tickets"] });
            })}>Open ticket</Button>
          </Card>
          <Filters search={search} onSearch={setSearch}>
            <Field label="Priority">
              <select className={controlClass} value={priorityFilter} onChange={(event) => setPriorityFilter(event.target.value)}>
                <option value="all">All</option>
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
              </select>
            </Field>
            <Field label="Status">
              <select className={controlClass} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="all">All</option>
                <option value="open">Open</option>
                <option value="waiting">Waiting</option>
                <option value="resolved">Resolved</option>
              </select>
            </Field>
          </Filters>
          {data.tickets.filter((ticket) => (priorityFilter === "all" || ticket.priority === priorityFilter) && (statusFilter === "all" || ticket.status === statusFilter) && matches(search, [ticket.title, ticket.requester, ticket.orgName, ticket.status])).map((ticket) => <TicketRow key={ticket.id} ticket={ticket} onDone={async () => { await client.invalidateQueries({ queryKey: ["platform-tickets"] }); }} />)}
        </>
      ) : null}
    </DeskFrame>
  );
}

function SupportCard() {
  const { boot, reload, chooseOrg } = useWorkspace();
  const orgs = useQuery({ queryKey: ["platform-orgs"], queryFn: () => listPlatformOrgs() });
  const [supportOrg, setSupportOrg] = useState(boot.org.id);
  const [reason, setReason] = useState("");
  const [minutes, setMinutes] = useState("15");
  return (
    <Card className="grid gap-3">
      <h2 className="font-medium">Support session</h2>
      {boot.support ? <p className="text-sm">Active for {boot.support.orgName} until {boot.support.expiresAt}. {boot.support.reason}</p> : <p className="text-sm text-muted">Read-only and written to the audit log. It ends on its own when the minutes run out.</p>}
      <Field label="Workspace">
        <select className={controlClass} value={supportOrg} onChange={(event) => setSupportOrg(event.target.value)}>
          {(orgs.data ?? []).map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}
        </select>
      </Field>
      <Field label="Reason"><input className={controlClass} value={reason} onChange={(event) => setReason(event.target.value)} /></Field>
      <Field label="Minutes"><input className={controlClass} value={minutes} onChange={(event) => setMinutes(event.target.value)} /></Field>
      <div className="flex gap-2">
        <Button onClick={() => void startSupport({ data: { orgId: supportOrg, reason, minutes: Number(minutes) } }).then(async (result) => {
          if (!result.ok) return toast.error(result.error);
          chooseOrg(supportOrg);
          await reload();
        })}>Start</Button>
        {boot.support ? <Button variant="quiet" onClick={() => void endSupport().then(async (result) => {
          if (!result.ok) return toast.error(result.error);
          await reload();
        })}>End</Button> : null}
      </div>
    </Card>
  );
}

function TicketRow({ ticket, onDone }: { ticket: { id: string; title: string; requester: string; priority: string; status: string; orgName: string }; onDone: () => Promise<void> }) {
  const [status, setStatus] = useState(ticket.status);
  const [note, setNote] = useState("");
  return (
    <Card className="grid gap-3">
      <h2 className="font-medium">{ticket.title}</h2>
      <p className="text-sm text-muted">{ticket.requester} · {ticket.orgName} · {ticket.priority} · {ticket.status}</p>
      <Field label="Status">
        <select className={controlClass} value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="open">Open</option>
          <option value="waiting">Waiting</option>
          <option value="resolved">Resolved</option>
        </select>
      </Field>
      <Field label="Note"><input className={controlClass} value={note} onChange={(event) => setNote(event.target.value)} /></Field>
      <Button variant="quiet" onClick={() => void updateTicket({ data: { id: ticket.id, status, note } }).then(async (result) => {
        if (!result.ok) return toast.error(result.error);
        setNote("");
        await onDone();
      })}>Save update</Button>
    </Card>
  );
}

export function BackupView() {
  const client = useQueryClient();
  const query = useRows("platform-backups", () => listBackups());
  const [kind, setKind] = useState("database");
  const [status, setStatus] = useState("not_run");
  const [integrity, setIntegrity] = useState("not_checked");
  const [note, setNote] = useState("");
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  return (
    <DeskFrame title="Backup view" lede="No backup service is connected. A row here is a note a person wrote. It is not proof that a backup ran, and this page cannot restore the database.">
      <Gate error={query.error} loading={query.isLoading} />
      {query.data ? (
        <>
          <Card className="grid gap-3">
            <h2 className="font-medium">Record a check</h2>
            <Field label="Kind">
              <select className={controlClass} value={kind} onChange={(event) => setKind(event.target.value)}>
                <option value="database">Database</option>
                <option value="media">Media</option>
              </select>
            </Field>
            <Field label="Status">
              <select className={controlClass} value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="not_run">Not run</option>
                <option value="recorded">Recorded by an operator</option>
                <option value="failed">Failed</option>
              </select>
            </Field>
            <Field label="Integrity">
              <select className={controlClass} value={integrity} onChange={(event) => setIntegrity(event.target.value)}>
                <option value="not_checked">Not checked</option>
                <option value="passed">Passed</option>
                <option value="failed">Failed</option>
              </select>
            </Field>
            <Field label="Note"><textarea className={`${controlClass} min-h-20 py-3`} value={note} onChange={(event) => setNote(event.target.value)} /></Field>
            <Button onClick={() => void saveBackup({ data: { kind, status, integrity, note } }).then(async (result) => {
              if (!result.ok) return toast.error(result.error);
              setNote("");
              await client.invalidateQueries({ queryKey: ["platform-backups"] });
            })}>Save record</Button>
          </Card>
          <Filters search={search} onSearch={setSearch}>
            <Field label="Kind">
              <select className={controlClass} value={kindFilter} onChange={(event) => setKindFilter(event.target.value)}>
                <option value="all">All</option>
                <option value="database">Database</option>
                <option value="media">Media</option>
              </select>
            </Field>
            <Field label="Status">
              <select className={controlClass} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="all">All</option>
                <option value="not_run">Not run</option>
                <option value="recorded">Recorded by an operator</option>
                <option value="failed">Failed</option>
              </select>
            </Field>
          </Filters>
          {query.data.filter((row) => (kindFilter === "all" || row.kind === kindFilter) && (statusFilter === "all" || row.status === statusFilter) && matches(search, [row.kind, row.status, row.integrity, row.note])).map((row) => (
            <Card key={row.id}>
              <p className="font-medium">{row.kind} · {row.status} · {row.integrity}</p>
              <p className="mt-1 text-sm text-muted">{row.note}</p>
            </Card>
          ))}
        </>
      ) : null}
    </DeskFrame>
  );
}

export function DataRequestDesk() {
  const client = useQueryClient();
  const query = useRows("platform-data-requests", () => listDataRequests());
  const [orgId, setOrgId] = useState("");
  const [kind, setKind] = useState("export");
  const [requester, setRequester] = useState("");
  const [detail, setDetail] = useState("");
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const data = query.data;
  return (
    <DeskFrame title="Data requests" lede="Export downloads posts, brands, and members. It does not include network tokens or passwords. Delete removes that workspace after you type its name. A retention number is stored and is not applied automatically.">
      <Gate error={query.error} loading={query.isLoading} />
      {data ? (
        <>
          <Card className="grid gap-3">
            <h2 className="font-medium">Open a request</h2>
            <Field label="Workspace">
              <select className={controlClass} value={orgId} onChange={(event) => setOrgId(event.target.value)}>
                <option value="">Choose</option>
                {data.organizations.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}
              </select>
            </Field>
            <Field label="Kind">
              <select className={controlClass} value={kind} onChange={(event) => setKind(event.target.value)}>
                <option value="export">Export</option>
                <option value="deletion">Deletion</option>
              </select>
            </Field>
            <Field label="Requester email"><input className={controlClass} value={requester} onChange={(event) => setRequester(event.target.value)} /></Field>
            <Field label="Reason"><textarea className={`${controlClass} min-h-20 py-3`} value={detail} onChange={(event) => setDetail(event.target.value)} /></Field>
            <Button onClick={() => void saveDataRequest({ data: { orgId, kind, requester, detail } }).then(async (result) => {
              if (!result.ok) return toast.error(result.error);
              setRequester(""); setDetail("");
              await client.invalidateQueries({ queryKey: ["platform-data-requests"] });
            })}>Open request</Button>
          </Card>
          <RetentionCard organizations={data.organizations} />
          <Filters search={search} onSearch={setSearch}>
            <Field label="Kind">
              <select className={controlClass} value={kindFilter} onChange={(event) => setKindFilter(event.target.value)}>
                <option value="all">All</option>
                <option value="export">Export</option>
                <option value="deletion">Deletion</option>
              </select>
            </Field>
            <Field label="Status">
              <select className={controlClass} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="all">All</option>
                <option value="open">Open</option>
                <option value="approved">Approved</option>
                <option value="completed">Completed</option>
                <option value="denied">Denied</option>
              </select>
            </Field>
          </Filters>
          {data.requests.filter((request) => (kindFilter === "all" || request.kind === kindFilter) && (statusFilter === "all" || request.status === statusFilter) && matches(search, [request.org_name, request.requester, request.kind, request.detail, request.status])).map((request) => <RequestRow key={request.id} request={request} onDone={async () => { await client.invalidateQueries({ queryKey: ["platform-data-requests"] }); }} />)}
        </>
      ) : null}
    </DeskFrame>
  );
}

function RetentionCard({ organizations }: { organizations: { id: string; name: string }[] }) {
  const client = useQueryClient();
  const saved = useQuery({ queryKey: ["retention"], queryFn: () => retentionReport() });
  const [orgId, setOrgId] = useState("");
  const [days, setDays] = useState("365");
  const [note, setNote] = useState("");
  return (
    <Card className="grid gap-3">
      <h2 className="font-medium">Retention</h2>
      <p className="text-sm text-muted">The number is stored with the workspace. The app does not delete rows when the period ends.</p>
      <Field label="Workspace">
        <select className={controlClass} value={orgId} onChange={(event) => setOrgId(event.target.value)}>
          <option value="">Choose</option>
          {organizations.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}
        </select>
      </Field>
      <Field label="Days"><input className={controlClass} value={days} onChange={(event) => setDays(event.target.value)} /></Field>
      <Field label="Note"><input className={controlClass} value={note} onChange={(event) => setNote(event.target.value)} /></Field>
      <Button variant="quiet" onClick={() => void saveRetention({ data: { orgId, days: Number(days), note } }).then(async (result) => {
        if (!result.ok) return toast.error(result.error);
        setNote("");
        await client.invalidateQueries({ queryKey: ["retention"] });
      })}>Save retention</Button>
      {(saved.data ?? []).map((row) => <p key={row.orgId} className="text-sm text-muted">{row.name} · {row.days} days · {row.note}</p>)}
    </Card>
  );
}

function RequestRow({ request, onDone }: { request: { id: string; org_id: string; kind: string; requester: string; status: string; detail: string; org_name: string }; onDone: () => Promise<void> }) {
  const [status, setStatus] = useState(request.status);
  const [detail, setDetail] = useState("");
  const [confirm, setConfirm] = useState("");
  const [reason, setReason] = useState("");
  return (
    <Card className="grid gap-3">
      <h2 className="font-medium">{request.org_name} · {request.kind}</h2>
      <p className="text-sm text-muted">{request.requester} · {request.status}</p>
      <p className="text-sm">{request.detail}</p>
      <Field label="Status">
        <select className={controlClass} value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="open">Open</option>
          <option value="approved">Approved</option>
          <option value="completed">Completed</option>
          <option value="denied">Denied</option>
        </select>
      </Field>
      <Field label="What changed"><input className={controlClass} value={detail} onChange={(event) => setDetail(event.target.value)} /></Field>
      <Button variant="quiet" onClick={() => void updateDataRequest({ data: { id: request.id, status, detail } }).then(async (result) => {
        if (!result.ok) return toast.error(result.error);
        setDetail("");
        await onDone();
      })}>Save update</Button>
      {request.kind === "export" ? <Button variant="quiet" onClick={() => void platformExport({ data: { orgId: request.org_id } }).then((file) => {
        const blob = new Blob([JSON.stringify(file, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `${request.org_name.replace(/\s+/g, "-").toLowerCase()}-export.json`;
        link.click();
        URL.revokeObjectURL(url);
      }).catch((err: unknown) => toast.error(err instanceof Error ? err.message : "Export failed"))}>Download export</Button> : null}
      {request.kind === "deletion" ? (
        <>
          <Field label="Type the workspace name"><input className={controlClass} value={confirm} onChange={(event) => setConfirm(event.target.value)} /></Field>
          <Field label="Reason"><input className={controlClass} value={reason} onChange={(event) => setReason(event.target.value)} /></Field>
          <Button variant="danger" onClick={() => void platformDeleteWorkspace({ data: { orgId: request.org_id, confirm, reason } }).then(async (result) => {
            if (!result.ok) return toast.error(result.error);
            toast.success("Workspace deleted");
            await onDone();
          })}>Delete workspace</Button>
        </>
      ) : null}
    </Card>
  );
}

export function BillingDesk() {
  const client = useQueryClient();
  const query = useRows("platform-billing", () => listBillingNotes());
  const [chosenOrg, setOrgId] = useState("");
  const [plan, setPlan] = useState("studio");
  const [credit, setCredit] = useState("0");
  const [reason, setReason] = useState("");
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState("all");
  const data = query.data;
  const orgId = chosenOrg || data?.organizations[0]?.id || "";
  async function reload() {
    await client.invalidateQueries({ queryKey: ["platform-billing"] });
  }
  return (
    <DeskFrame title="Billing desk" lede="A plan change or credit is recorded only. No card is charged or refunded. Revenue stays unavailable because no payment provider is connected.">
      <Gate error={query.error} loading={query.isLoading} />
      {data ? (
        <>
          <Card className="grid gap-3">
            <h2 className="font-medium">Billing note</h2>
            <Field label="Workspace">
              <select className={controlClass} value={orgId} onChange={(event) => setOrgId(event.target.value)}>
                {data.organizations.map((org) => <option key={org.id} value={org.id}>{org.name} · {org.plan}</option>)}
              </select>
            </Field>
            <Field label="Plan">
              <select className={controlClass} value={plan} onChange={(event) => setPlan(event.target.value)}>
                <option value="trial">Trial</option>
                <option value="influencer">Influencer</option>
                <option value="studio">Studio</option>
                <option value="agency">Agency</option>
              </select>
            </Field>
            <Field label="Reason"><input className={controlClass} value={reason} onChange={(event) => setReason(event.target.value)} /></Field>
            <Button variant="quiet" onClick={() => void recordAdjustment({ data: { orgId, kind: "plan", plan, reason } }).then(async (result) => {
              if (!result.ok) return toast.error(result.error);
              toast.success("Plan change recorded");
              await reload();
            })}>Record plan change</Button>
            <Field label="Credit cents"><input className={controlClass} value={credit} onChange={(event) => setCredit(event.target.value)} /></Field>
            <Button variant="quiet" onClick={() => void recordAdjustment({ data: { orgId, kind: "credit", amountCents: Number(credit), reason } }).then(async (result) => {
              if (!result.ok) return toast.error(result.error);
              toast.success("Credit recorded");
              await reload();
            })}>Record credit</Button>
          </Card>
          <Filters search={search} onSearch={setSearch}>
            <Field label="Kind">
              <select className={controlClass} value={kindFilter} onChange={(event) => setKindFilter(event.target.value)}>
                <option value="all">All</option>
                <option value="plan">Plan</option>
                <option value="credit">Credit</option>
              </select>
            </Field>
          </Filters>
          {data.notes.filter((note) => (kindFilter === "all" || note.kind === kindFilter) && matches(search, [note.orgName, note.reason, note.result, note.kind])).map((note) => (
            <Card key={note.id}>
              <p className="font-medium">{note.orgName} · {note.kind}{note.amountCents != null ? ` · ${note.amountCents} cents` : ""}</p>
              <p className="mt-1 text-sm text-muted">{note.reason} · {note.result}</p>
            </Card>
          ))}
        </>
      ) : null}
    </DeskFrame>
  );
}

export function NetworkDesk() {
  const query = useRows("platform-jobs", () => listPlatformPublishJobs());
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState("all");
  return (
    <DeskFrame title="Network desk" lede="These are publishing jobs stored in the app. A failed job was not confirmed by the network. This page does not retry a post.">
      <Gate error={query.error} loading={query.isLoading} />
      {query.data ? (
        <>
          <p className="text-sm text-muted">{query.data.counts.length ? query.data.counts.map((row) => `${row.state} ${row.count}`).join(" · ") : "No jobs yet."}</p>
          <Filters search={search} onSearch={setSearch}>
            <Field label="State">
              <select className={controlClass} value={stateFilter} onChange={(event) => setStateFilter(event.target.value)}>
                <option value="all">All</option>
                {query.data.counts.map((row) => <option key={row.state} value={row.state}>{row.state}</option>)}
              </select>
            </Field>
          </Filters>
          {query.data.jobs.filter((job) => (stateFilter === "all" || job.state === stateFilter) && matches(search, [job.orgName, job.provider, job.state, job.detail])).map((job) => (
            <Card key={job.id}>
              <p className="font-medium">{job.orgName} · {job.provider} · {job.state}</p>
              <p className="mt-1 text-sm text-muted">{job.detail}</p>
            </Card>
          ))}
        </>
      ) : null}
    </DeskFrame>
  );
}
