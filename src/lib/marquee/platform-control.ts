import { createServerFn } from "@tanstack/react-start";
import { getSql, type Sql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { costMicros, dollarsToRate } from "@/lib/marquee/ai-rates";
import { platformCan } from "../../../scripts/platform-access.mjs";

type Result = { ok: true } | { ok: false; error: string };

function clip(value: unknown, max: number) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

function fail(message: string): never {
  throw new Error(message);
}

async function roleOf(sql: Sql, userId: string) {
  const rows = await sql<{ role: string }>`select role from platform_admins where user_id = ${userId}`;
  return rows[0]?.role ?? null;
}

async function allow(sql: Sql, userId: string, permission: string) {
  if (!platformCan(await roleOf(sql, userId), permission)) fail("Your platform role cannot do that.");
}

async function audit(sql: Sql, actorId: string, action: string, target: string, reason: string, result: string) {
  await sql`
    insert into platform_audit (id, actor_id, action, target, reason, result)
    values (${crypto.randomUUID()}, ${actorId}, ${action}, ${target}, ${reason.slice(0, 500)}, ${result.slice(0, 200)})
  `;
}

export const subscriptionReport = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await allow(sql, context.userId, "billing.read");
    const rows = await sql<{ plan: string; billing_provider: string; billing_status: string; n: number }>`
      select plan, billing_provider, billing_status, count(*)::int as n
      from organizations
      group by plan, billing_provider, billing_status
      order by plan
    `;
    const credits = await sql<{ n: number }>`
      select coalesce(sum(amount_cents), 0)::int as n from billing_adjustments where kind = 'credit'
    `;
    const stored = await sql<{ provider: string; currency: string; cents: number; n: number }>`
      select provider, currency, coalesce(sum(amount_cents), 0)::int as cents, count(*)::int as n
      from provider_payments
      where created_at >= date_trunc('month', now())
      group by provider, currency
    `;
    const start = new Date();
    start.setUTCDate(1);
    start.setUTCHours(0, 0, 0, 0);
    const end = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    const began = start.toISOString().replace(/\.\d{3}Z$/, "Z");
    const { stripeCollected, paypalCollected } = await import("./billing.server");
    const stripe = await stripeCollected(Math.floor(start.getTime() / 1000)).catch((error: unknown) => ({
      ok: false as const,
      error: error instanceof Error ? error.message : "Stripe could not be reached.",
    }));
    const paypal = await paypalCollected(began, end).catch((error: unknown) => ({
      ok: false as const,
      error: error instanceof Error ? error.message : "PayPal could not be reached.",
    }));
    return {
      rows: rows.map((row) => ({
        plan: row.plan,
        provider: row.billing_provider || "none",
        status: row.billing_status || "none",
        count: Number(row.n),
      })),
      recordedCreditCents: Number(credits[0]?.n ?? 0),
      stripe,
      paypal,
      stored: stored.map((row) => ({ provider: row.provider, currency: row.currency, cents: Number(row.cents), count: Number(row.n) })),
    };
  });

export const aiReport = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await allow(sql, context.userId, "audit.read");
    const usage = await sql<{ org_id: string; name: string; input_tokens: number; output_tokens: number; cost_micros: number; priced: number; unpriced: number }>`
      select o.id as org_id, o.name,
        coalesce(sum(l.input_tokens), 0)::int as input_tokens,
        coalesce(sum(l.output_tokens), 0)::int as output_tokens,
        coalesce(sum(case when l.priced then l.cost_micros else 0 end), 0)::int as cost_micros,
        coalesce(sum(case when l.priced then 1 else 0 end), 0)::int as priced,
        coalesce(sum(case when l.id is not null and not l.priced then 1 else 0 end), 0)::int as unpriced
      from organizations o
      left join ai_ledger l on l.org_id = o.id and l.created_at >= date_trunc('month', now())
      group by o.id, o.name
      order by cost_micros desc, o.name
      limit 80
    `;
    const alerts = await sql<{ id: string; org_id: string | null; name: string | null; run_limit: number; cost_limit_cents: number; note: string }>`
      select a.id, a.org_id, o.name, a.run_limit, a.cost_limit_cents, a.note
      from ai_spend_alerts a
      left join organizations o on o.id = a.org_id
      order by a.created_at desc
      limit 50
    `;
    const rates = await sql<{ provider: string; model: string; input_micros_per_mtok: number; output_micros_per_mtok: number }>`
      select provider, model, input_micros_per_mtok, output_micros_per_mtok from ai_rates order by provider, model
    `;
    const totals = new Map(usage.map((row) => [row.org_id, row]));
    const allMicros = usage.reduce((sum, row) => sum + Number(row.cost_micros), 0);
    const allRuns = usage.reduce((sum, row) => sum + Number(row.priced) + Number(row.unpriced), 0);
    return {
      usage: usage.map((row) => ({
        orgId: row.org_id,
        name: row.name,
        runs: Number(row.priced) + Number(row.unpriced),
        inputTokens: Number(row.input_tokens),
        outputTokens: Number(row.output_tokens),
        costCents: Math.round(Number(row.cost_micros) / 10_000),
        unpriced: Number(row.unpriced),
      })),
      rates: rates.map((row) => ({
        provider: row.provider,
        model: row.model,
        input: Number(row.input_micros_per_mtok) / 1_000_000,
        output: Number(row.output_micros_per_mtok) / 1_000_000,
      })),
      alerts: alerts.map((row) => {
        const item = row.org_id ? totals.get(row.org_id) : null;
        const runs = item ? Number(item.priced) + Number(item.unpriced) : allRuns;
        const cents = Math.round((item ? Number(item.cost_micros) : allMicros) / 10_000);
        const overRuns = runs >= Number(row.run_limit);
        const overCost = Number(row.cost_limit_cents) > 0 && cents >= Number(row.cost_limit_cents);
        return { id: row.id, orgName: row.name || "All workspaces", runLimit: Number(row.run_limit), costLimitCents: Number(row.cost_limit_cents), runs, cents, note: row.note, over: overRuns || overCost };
      }),
    };
  });

export const saveAiAlert = createServerFn({ method: "POST" })
  .validator((input: { orgId?: string; runLimit?: number; costLimitCents?: number; note?: string }) => ({
    orgId: clip(input?.orgId, 80),
    runLimit: Math.min(100000, Math.max(1, Math.round(Number(input?.runLimit) || 0))),
    costLimitCents: Math.min(10_000_000, Math.max(0, Math.round(Number(input?.costLimitCents) || 0))),
    note: clip(input?.note, 300),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    await allow(sql, context.userId, "flags.write");
    if (data.note.length < 8) return { ok: false, error: "Enter a note of at least 8 characters." };
    if (data.orgId) {
      const found = await sql`select id from organizations where id = ${data.orgId}`;
      if (!found[0]) return { ok: false, error: "That workspace does not exist." };
    }
    await sql`
      insert into ai_spend_alerts (id, org_id, run_limit, cost_limit_cents, note, created_by)
      values (${crypto.randomUUID()}, ${data.orgId || null}, ${data.runLimit}, ${data.costLimitCents}, ${data.note}, ${context.userId})
    `;
    await audit(sql, context.userId, "ai.alert", data.orgId || "all", data.note, String(data.runLimit));
    return { ok: true };
  });

export const saveAiRate = createServerFn({ method: "POST" })
  .validator((input: { provider?: string; model?: string; input?: string; output?: string }) => ({
    provider: clip(input?.provider, 20),
    model: clip(input?.model, 80),
    input: clip(input?.input, 20),
    output: clip(input?.output, 20),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    await allow(sql, context.userId, "flags.write");
    if (data.provider !== "gemini" && data.provider !== "xai") return { ok: false, error: "Use gemini or xai." };
    if (!data.model) return { ok: false, error: "Enter the model name." };
    const input = dollarsToRate(data.input);
    const output = dollarsToRate(data.output);
    if (input == null || output == null) return { ok: false, error: "Enter a dollar rate per million tokens." };
    const sample = costMicros(1_000_000, 0, input, output);
    if (sample < 0) return { ok: false, error: "That rate is not usable." };
    await sql`
      insert into ai_rates (provider, model, input_micros_per_mtok, output_micros_per_mtok, updated_at)
      values (${data.provider}, ${data.model}, ${input}, ${output}, now())
      on conflict (provider, model) do update
      set input_micros_per_mtok = ${input}, output_micros_per_mtok = ${output}, updated_at = now()
    `;
    await audit(sql, context.userId, "ai.rate", `${data.provider}:${data.model}`, `${data.input} / ${data.output}`, "saved");
    return { ok: true };
  });

export const healthReport = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const role = await roleOf(sql, context.userId);
    if (!platformCan(role, "integrations.read") && !platformCan(role, "flags.write") && !platformCan(role, "publishing.read")) {
      fail("Your platform role cannot open integration health.");
    }
    const accounts = await sql<{ provider: string; status: string; n: number }>`
      select provider, status, count(*)::int as n from social_accounts group by provider, status order by provider
    `;
    const flags = await sql<{ key: string; enabled: unknown }>`select key, enabled from feature_flags order by key`;
    const known = ["publishing", "automations", "ai", "integrations"];
    const flagMap = new Map(flags.map((row) => [row.key, row.enabled === true || row.enabled === "t" || row.enabled === "true" || row.enabled === 1]));
    const failed = await sql<{ n: number }>`select count(*)::int as n from publish_jobs where state in ('failed', 'dead')`;
    return {
      accounts: accounts.map((row) => ({ provider: row.provider, status: row.status, count: Number(row.n) })),
      flags: known.map((key) => ({ key, enabled: flagMap.get(key) ?? true })),
      failedJobs: Number(failed[0]?.n ?? 0),
    };
  });

export const listNoticeOrgs = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await allow(sql, context.userId, "incidents.manage");
    return sql<{ id: string; name: string }>`select id, name from organizations order by name limit 80`;
  });

export const sendCustomerNotice = createServerFn({ method: "POST" })
  .validator((input: { orgId?: string; title?: string; body?: string }) => ({
    orgId: clip(input?.orgId, 80),
    title: clip(input?.title, 120),
    body: clip(input?.body, 500),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    await allow(sql, context.userId, "incidents.manage");
    if (data.title.length < 3) return { ok: false, error: "Enter a title." };
    if (data.body.length < 8) return { ok: false, error: "Enter a message of at least 8 characters." };
    const members = await sql<{ user_id: string }>`
      select user_id from memberships where org_id = ${data.orgId} and status = 'active'
    `;
    if (!members.length) return { ok: false, error: "That workspace has no active people." };
    for (const member of members) {
      await sql`
        insert into notifications (id, org_id, user_id, title, body)
        values (${crypto.randomUUID()}, ${data.orgId}, ${member.user_id}, ${data.title}, ${data.body})
      `;
    }
    await audit(sql, context.userId, "notice.sent", data.orgId, data.title, String(members.length));
    return { ok: true };
  });

export const retentionReport = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await allow(sql, context.userId, "data.manage");
    const rows = await sql<{ org_id: string; name: string; days: number; note: string }>`
      select p.org_id, o.name, p.days, p.note
      from retention_policies p
      join organizations o on o.id = p.org_id
      order by o.name
    `;
    return rows.map((row) => ({ orgId: row.org_id, name: row.name, days: Number(row.days), note: row.note }));
  });

export const saveRetention = createServerFn({ method: "POST" })
  .validator((input: { orgId?: string; days?: number; note?: string }) => ({
    orgId: clip(input?.orgId, 80),
    days: Math.min(3650, Math.max(1, Math.round(Number(input?.days) || 0))),
    note: clip(input?.note, 300),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    await allow(sql, context.userId, "data.manage");
    if (!data.orgId) return { ok: false, error: "Choose a workspace." };
    if (data.note.length < 8) return { ok: false, error: "Enter a note of at least 8 characters." };
    const found = await sql`select id from organizations where id = ${data.orgId}`;
    if (!found[0]) return { ok: false, error: "That workspace does not exist." };
    await sql`
      insert into retention_policies (org_id, days, note, updated_by, updated_at)
      values (${data.orgId}, ${data.days}, ${data.note}, ${context.userId}, now())
      on conflict (org_id) do update set days = ${data.days}, note = ${data.note}, updated_by = ${context.userId}, updated_at = now()
    `;
    await audit(sql, context.userId, "retention.saved", data.orgId, data.note, `${data.days} days, not auto-enforced`);
    return { ok: true };
  });

export const platformExport = createServerFn({ method: "GET" })
  .validator((input: { orgId?: string }) => ({ orgId: clip(input?.orgId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await allow(sql, context.userId, "data.manage");
    const orgs = await sql<{ id: string; name: string; timezone: string; plan: string }>`
      select id, name, timezone, plan from organizations where id = ${data.orgId}
    `;
    const org = orgs[0];
    if (!org) fail("That workspace does not exist.");
    const posts = await sql<{ id: string; status: string; master_caption: string }>`
      select id, status, master_caption from posts where org_id = ${org.id} order by created_at desc limit 500
    `;
    const brands = await sql<{ id: string; name: string }>`select id, name from brands where org_id = ${org.id}`;
    const members = await sql<{ email: string; role: string }>`select email, role from memberships where org_id = ${org.id}`;
    await audit(sql, context.userId, "data.exported", org.id, "Platform export", `${posts.length} posts`);
    return {
      org: { id: org.id, name: org.name, timezone: org.timezone, plan: org.plan },
      brands,
      members,
      posts: posts.map((row) => ({ id: row.id, status: row.status, caption: row.master_caption })),
      note: "Network tokens and passwords are not included.",
    };
  });

export const platformDeleteWorkspace = createServerFn({ method: "POST" })
  .validator((input: { orgId?: string; confirm?: string; reason?: string }) => ({
    orgId: clip(input?.orgId, 80),
    confirm: clip(input?.confirm, 120),
    reason: clip(input?.reason, 300),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    await allow(sql, context.userId, "data.manage");
    if (data.reason.length < 8) return { ok: false, error: "Enter a reason of at least 8 characters." };
    const orgs = await sql<{ id: string; name: string }>`select id, name from organizations where id = ${data.orgId}`;
    const org = orgs[0];
    if (!org) return { ok: false, error: "That workspace does not exist." };
    if (data.confirm !== org.name) return { ok: false, error: "Type the workspace name to delete it." };
    await audit(sql, context.userId, "data.deleted", org.id, data.reason, org.name);
    await sql`delete from organizations where id = ${org.id}`;
    return { ok: true };
  });
