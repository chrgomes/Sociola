import { createServerFn } from "@tanstack/react-start";
import { getSql, type Sql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { platformCan } from "../../../scripts/platform-access.mjs";

type Result = { ok: true; id?: string } | { ok: false; error: string };

function id() {
  return crypto.randomUUID();
}

function clip(value: unknown, max: number) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

function fail(message: string): never {
  throw new Error(message);
}

function oneOf<T extends string>(value: string, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

async function roleOf(sql: Sql, userId: string) {
  const rows = await sql<{ role: string }>`select role from platform_admins where user_id = ${userId}`;
  return rows[0]?.role ?? null;
}

async function allow(sql: Sql, userId: string, permission: string) {
  const role = await roleOf(sql, userId);
  if (!platformCan(role, permission)) fail("Your platform role cannot do that.");
}

async function audit(sql: Sql, actorId: string, action: string, target: string, reason: string, result: string) {
  await sql`
    insert into platform_audit (id, actor_id, action, target, reason, result)
    values (${id()}, ${actorId}, ${action}, ${target}, ${reason.slice(0, 500)}, ${result.slice(0, 200)})
  `;
}

const severities = ["low", "medium", "high"] as const;
const incidentStatuses = ["open", "investigating", "monitoring", "resolved"] as const;
const priorities = ["low", "normal", "high"] as const;
const ticketStatuses = ["open", "waiting", "resolved"] as const;
const backupKinds = ["database", "media"] as const;
const backupStatuses = ["recorded", "failed", "not_run"] as const;
const integrityValues = ["not_checked", "passed", "failed"] as const;
const requestKinds = ["export", "deletion"] as const;
const requestStatuses = ["open", "approved", "completed", "denied"] as const;

export type DeskOrg = { id: string; name: string };

async function orgs(sql: Sql): Promise<DeskOrg[]> {
  const rows = await sql<{ id: string; name: string }>`select id, name from organizations order by name limit 80`;
  return rows.map((row) => ({ id: row.id, name: row.name }));
}

export const listIncidents = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await allow(sql, context.userId, "incidents.manage");
    const rows = await sql<{ id: string; title: string; severity: string; status: string; owner_name: string; detail: string; created_at: unknown }>`
      select id, title, severity, status, owner_name, detail, created_at
      from platform_incidents order by updated_at desc limit 50
    `;
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      severity: row.severity,
      status: row.status,
      ownerName: row.owner_name,
      detail: row.detail,
      createdAt: String(row.created_at),
    }));
  });

export const saveIncident = createServerFn({ method: "POST" })
  .validator((input: { title?: string; severity?: string; ownerName?: string; detail?: string }) => ({
    title: clip(input?.title, 140),
    severity: oneOf(clip(input?.severity, 20), severities, "medium"),
    ownerName: clip(input?.ownerName, 80),
    detail: clip(input?.detail, 1000),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    await allow(sql, context.userId, "incidents.manage");
    if (data.title.length < 4) return { ok: false, error: "Enter a title." };
    if (data.detail.length < 8) return { ok: false, error: "Enter a note of at least 8 characters." };
    const incidentId = id();
    await sql`
      insert into platform_incidents (id, title, severity, status, owner_name, detail, created_by)
      values (${incidentId}, ${data.title}, ${data.severity}, 'open', ${data.ownerName}, ${data.detail}, ${context.userId})
    `;
    await audit(sql, context.userId, "incident.opened", incidentId, data.detail, data.severity);
    return { ok: true, id: incidentId };
  });

export const updateIncident = createServerFn({ method: "POST" })
  .validator((input: { id?: string; status?: string; note?: string }) => ({
    id: clip(input?.id, 80),
    status: oneOf(clip(input?.status, 20), incidentStatuses, "open"),
    note: clip(input?.note, 1000),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    await allow(sql, context.userId, "incidents.manage");
    if (!data.id) return { ok: false, error: "Choose an incident." };
    if (data.note.length < 8) return { ok: false, error: "Enter a note of at least 8 characters." };
    const rows = await sql`select id from platform_incidents where id = ${data.id}`;
    if (!rows[0]) return { ok: false, error: "Incident not found." };
    await sql`update platform_incidents set status = ${data.status}, updated_at = now() where id = ${data.id}`;
    await sql`
      insert into platform_incident_notes (id, incident_id, body, actor_id)
      values (${id()}, ${data.id}, ${data.note}, ${context.userId})
    `;
    await audit(sql, context.userId, "incident.updated", data.id, data.note, data.status);
    return { ok: true };
  });

export const listTickets = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await allow(sql, context.userId, "tickets.manage");
    const rows = await sql<{ id: string; title: string; requester: string; priority: string; status: string; org_name: string | null }>`
      select t.id, t.title, t.requester, t.priority, t.status, o.name as org_name
      from platform_tickets t
      left join organizations o on o.id = t.org_id
      order by t.updated_at desc limit 50
    `;
    return { organizations: await orgs(sql), tickets: rows.map((row) => ({ ...row, orgName: row.org_name ?? "No workspace" })) };
  });

export const saveTicket = createServerFn({ method: "POST" })
  .validator((input: { title?: string; requester?: string; priority?: string; orgId?: string; note?: string }) => ({
    title: clip(input?.title, 140),
    requester: clip(input?.requester, 180),
    priority: oneOf(clip(input?.priority, 20), priorities, "normal"),
    orgId: clip(input?.orgId, 80),
    note: clip(input?.note, 1000),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    await allow(sql, context.userId, "tickets.manage");
    if (data.title.length < 4) return { ok: false, error: "Enter a title." };
    if (!data.requester.includes("@")) return { ok: false, error: "Enter the requester email." };
    if (data.note.length < 8) return { ok: false, error: "Enter a note of at least 8 characters." };
    const ticketId = id();
    const orgId = data.orgId || null;
    await sql`
      insert into platform_tickets (id, title, org_id, requester, priority, status, created_by)
      values (${ticketId}, ${data.title}, ${orgId}, ${data.requester}, ${data.priority}, 'open', ${context.userId})
    `;
    await sql`
      insert into platform_ticket_notes (id, ticket_id, body, actor_id)
      values (${id()}, ${ticketId}, ${data.note}, ${context.userId})
    `;
    await audit(sql, context.userId, "ticket.opened", ticketId, data.note, data.priority);
    return { ok: true, id: ticketId };
  });

export const updateTicket = createServerFn({ method: "POST" })
  .validator((input: { id?: string; status?: string; note?: string }) => ({
    id: clip(input?.id, 80),
    status: oneOf(clip(input?.status, 20), ticketStatuses, "open"),
    note: clip(input?.note, 1000),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    await allow(sql, context.userId, "tickets.manage");
    if (!data.id) return { ok: false, error: "Choose a ticket." };
    if (data.note.length < 8) return { ok: false, error: "Enter a note of at least 8 characters." };
    const rows = await sql`select id from platform_tickets where id = ${data.id}`;
    if (!rows[0]) return { ok: false, error: "Ticket not found." };
    await sql`update platform_tickets set status = ${data.status}, updated_at = now() where id = ${data.id}`;
    await sql`
      insert into platform_ticket_notes (id, ticket_id, body, actor_id)
      values (${id()}, ${data.id}, ${data.note}, ${context.userId})
    `;
    await audit(sql, context.userId, "ticket.updated", data.id, data.note, data.status);
    return { ok: true };
  });

export const listBackups = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await allow(sql, context.userId, "backups.manage");
    const rows = await sql<{ id: string; kind: string; status: string; integrity: string; note: string; created_at: unknown }>`
      select id, kind, status, integrity, note, created_at from platform_backups order by created_at desc limit 50
    `;
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      status: row.status,
      integrity: row.integrity,
      note: row.note,
      createdAt: String(row.created_at),
    }));
  });

export const saveBackup = createServerFn({ method: "POST" })
  .validator((input: { kind?: string; status?: string; integrity?: string; note?: string }) => ({
    kind: oneOf(clip(input?.kind, 20), backupKinds, "database"),
    status: oneOf(clip(input?.status, 20), backupStatuses, "not_run"),
    integrity: oneOf(clip(input?.integrity, 20), integrityValues, "not_checked"),
    note: clip(input?.note, 1000),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    await allow(sql, context.userId, "backups.manage");
    if (data.note.length < 8) return { ok: false, error: "Enter a note of at least 8 characters." };
    const backupId = id();
    await sql`
      insert into platform_backups (id, kind, status, integrity, note, created_by)
      values (${backupId}, ${data.kind}, ${data.status}, ${data.integrity}, ${data.note}, ${context.userId})
    `;
    await audit(sql, context.userId, "backup.recorded", backupId, data.note, data.status);
    return { ok: true, id: backupId };
  });

export const listDataRequests = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await allow(sql, context.userId, "data.manage");
    const rows = await sql<{ id: string; org_id: string; kind: string; requester: string; status: string; detail: string; org_name: string }>`
      select r.id, r.org_id, r.kind, r.requester, r.status, r.detail, o.name as org_name
      from platform_data_requests r
      join organizations o on o.id = r.org_id
      order by r.updated_at desc limit 50
    `;
    return { organizations: await orgs(sql), requests: rows };
  });

export const saveDataRequest = createServerFn({ method: "POST" })
  .validator((input: { orgId?: string; kind?: string; requester?: string; detail?: string }) => ({
    orgId: clip(input?.orgId, 80),
    kind: oneOf(clip(input?.kind, 20), requestKinds, "export"),
    requester: clip(input?.requester, 180),
    detail: clip(input?.detail, 1000),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    await allow(sql, context.userId, "data.manage");
    if (!data.orgId) return { ok: false, error: "Choose a workspace." };
    if (!data.requester.includes("@")) return { ok: false, error: "Enter the requester email." };
    if (data.detail.length < 8) return { ok: false, error: "Enter a reason of at least 8 characters." };
    const found = await sql`select id from organizations where id = ${data.orgId}`;
    if (!found[0]) return { ok: false, error: "That workspace does not exist." };
    const requestId = id();
    await sql`
      insert into platform_data_requests (id, org_id, kind, requester, status, detail, created_by, due_at)
      values (
        ${requestId}, ${data.orgId}, ${data.kind}, ${data.requester}, 'open', ${data.detail}, ${context.userId},
        ${data.kind === "deletion" ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString() : null}
      )
    `;
    await audit(sql, context.userId, "data_request.opened", requestId, data.detail, data.kind);
    return { ok: true, id: requestId };
  });

export const updateDataRequest = createServerFn({ method: "POST" })
  .validator((input: { id?: string; status?: string; detail?: string }) => ({
    id: clip(input?.id, 80),
    status: oneOf(clip(input?.status, 20), requestStatuses, "open"),
    detail: clip(input?.detail, 1000),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    await allow(sql, context.userId, "data.manage");
    if (!data.id) return { ok: false, error: "Choose a request." };
    if (data.detail.length < 8) return { ok: false, error: "Enter a note of at least 8 characters." };
    const rows = await sql`select id from platform_data_requests where id = ${data.id}`;
    if (!rows[0]) return { ok: false, error: "Request not found." };
    await sql`update platform_data_requests set status = ${data.status}, detail = ${data.detail}, updated_at = now() where id = ${data.id}`;
    await audit(sql, context.userId, "data_request.updated", data.id, data.detail, data.status);
    return { ok: true };
  });
