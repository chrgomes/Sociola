import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";

function fail(message: string): never {
  throw new Error(message);
}

export const watchReport = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const role = await sql<{ role: string }>`select role from platform_admins where user_id = ${context.userId}`;
    if (role[0]?.role !== "super") fail("Only a super admin can open the watch list.");

    const integrations = await sql<{ org_name: string; provider: string; handle: string; status: string }>`
      select o.name as org_name, a.provider, a.handle, a.status
      from social_accounts a
      join organizations o on o.id = a.org_id
      where a.status not in ('connected', 'sandbox')
      order by o.name, a.provider
      limit 80
    `;
    const stuck = await sql<{ org_name: string; provider: string; state: string; detail: string; updated_at: unknown }>`
      select o.name as org_name, j.provider, j.state, j.detail, j.updated_at
      from publish_jobs j
      join organizations o on o.id = j.org_id
      where j.state in ('queued', 'locked', 'failed', 'ambiguous')
        and j.updated_at < now() - interval '15 minutes'
      order by j.updated_at
      limit 80
    `;
    const ai = await sql<{ name: string; budget: number; micros: number }>`
      select o.name, o.ai_budget_cents as budget,
        coalesce(sum(case when l.priced then l.cost_micros else 0 end), 0)::int as micros
      from organizations o
      left join ai_ledger l on l.org_id = o.id and l.created_at >= date_trunc('month', now())
      group by o.id, o.name, o.ai_budget_cents
      having o.ai_budget_cents > 0
        and coalesce(sum(case when l.priced then l.cost_micros else 0 end), 0) >= o.ai_budget_cents * 8000
      order by o.name
      limit 80
    `;
    const errors = await sql<{ name: string; n: number }>`
      select o.name, count(*)::int as n
      from publish_jobs j
      join organizations o on o.id = j.org_id
      where j.state in ('failed', 'dead') and j.updated_at >= now() - interval '7 days'
      group by o.id, o.name
      having count(*) >= 3
      order by n desc, o.name
      limit 80
    `;
    const payments = await sql<{ name: string; provider: string; status: string }>`
      select name, billing_provider as provider, billing_status as status
      from organizations
      where billing_provider <> ''
        and billing_status in ('past_due', 'unpaid', 'incomplete', 'incomplete_expired', 'suspended')
      order by name
      limit 80
    `;
    const logins = await sql<{ email: string; ips: number }>`
      select u.email, count(distinct s."ipAddress")::int as ips
      from "session" s
      join "user" u on u.id = s."userId"
      where s."createdAt" >= now() - interval '24 hours'
        and coalesce(s."ipAddress", '') <> ''
      group by u.email
      having count(distinct s."ipAddress") >= 2
      order by ips desc, u.email
      limit 40
    `;
    const privileges = await sql<{ actor: string; action: string; target: string; detail: string; created_at: unknown }>`
      select coalesce(u.email, a.user_id) as actor, a.action, o.name as target, a.detail, a.created_at
      from audit_logs a
      join organizations o on o.id = a.org_id
      left join "user" u on u.id = a.user_id
      where a.action in ('member.role', 'role.access', 'member.removed')
        and a.created_at >= now() - interval '14 days'
      order by a.created_at desc
      limit 40
    `;
    const platformRoles = await sql<{ actor: string; target: string; result: string; created_at: unknown }>`
      select coalesce(u.email, a.actor_id) as actor, a.target, a.result, a.created_at
      from platform_audit a
      left join "user" u on u.id = a.actor_id
      where a.action = 'role.changed' and a.created_at >= now() - interval '14 days'
      order by a.created_at desc
      limit 40
    `;
    const backups = await sql<{ kind: string; status: string; integrity: string; note: string; created_at: unknown }>`
      select kind, status, integrity, note, created_at
      from platform_backups
      where status = 'failed' or integrity in ('failed', 'not_checked')
      order by created_at desc
      limit 40
    `;
    const deletions = await sql<{ org_name: string; requester: string; status: string; due_at: unknown }>`
      select o.name as org_name, r.requester, r.status, r.due_at
      from platform_data_requests r
      join organizations o on o.id = r.org_id
      where r.kind = 'deletion'
        and r.status in ('open', 'approved')
        and r.due_at is not null
        and r.due_at <= now() + interval '7 days'
      order by r.due_at
      limit 40
    `;

    return {
      integrations: integrations.map((row) => ({ org: row.org_name, provider: row.provider, handle: row.handle, status: row.status })),
      stuck: stuck.map((row) => ({ org: row.org_name, provider: row.provider, state: row.state, detail: row.detail, updatedAt: String(row.updated_at) })),
      ai: ai.map((row) => ({
        org: row.name,
        budgetCents: Number(row.budget),
        spentCents: Math.round(Number(row.micros) / 10_000),
      })),
      errors: errors.map((row) => ({ org: row.name, count: Number(row.n) })),
      payments: payments.map((row) => ({ org: row.name, provider: row.provider, status: row.status })),
      logins: logins.map((row) => ({ email: row.email, addresses: Number(row.ips) })),
      privileges: [
        ...platformRoles.map((row) => ({
          who: row.actor,
          what: `Platform role for ${row.target} set to ${row.result}`,
          at: String(row.created_at),
        })),
        ...privileges.map((row) => ({
          who: row.actor,
          what: `${row.action} in ${row.target}. ${row.detail}`.trim(),
          at: String(row.created_at),
        })),
      ].slice(0, 40),
      backups: backups.map((row) => ({ kind: row.kind, status: row.status, integrity: row.integrity, note: row.note, at: String(row.created_at) })),
      deletions: deletions.map((row) => ({ org: row.org_name, requester: row.requester, status: row.status, dueAt: String(row.due_at) })),
    };
  });
