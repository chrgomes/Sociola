import { createServerFn } from "@tanstack/react-start";
import { getSql, type Sql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { passwordProblem } from "@/lib/auth/password-policy";
import { costMicros } from "@/lib/sociola/ai-rates";
import { isLocalDev } from "@/lib/local-dev";
import { assignDecision, platformCan, permissionsFor, supportDecision, suspendDecision } from "../../../scripts/platform-access.mjs";
import {
  PLANS,
  TIMEZONES,
  can,
  isRole,
  isAssignableRole,
  isAssignableAccess,
  accessFor,
  periodKey,
  planById,
  providerById,
  reviewVariant,
  suggestSlots,
  zonedLocalToIso,
  dayKey,
  type Permission,
  type PlanId,
  type Role,
} from "@/lib/sociola/domain";

function id(): string {
  return crypto.randomUUID();
}

function clip(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

function rec(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object") return {};
  return value as Record<string, unknown>;
}

function flag(value: unknown): boolean {
  return value === true || value === 1 || value === "t" || value === "true";
}

function num(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function asIso(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (value instanceof Date) return value.toISOString();
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function asDay(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function fail(message: string): never {
  throw new Error(message);
}

type Gate = {
  role: Role;
  org: {
    id: string;
    name: string;
    slug: string;
    plan: string;
    timezone: string;
    requireApproval: boolean;
    suspended: boolean;
    ownerUserId: string;
  };
};

async function platformRoleOf(sql: Sql, userId: string) {
  const rows = await sql<{ role: string }>`select role from platform_admins where user_id = ${userId}`;
  return rows[0]?.role ?? null;
}

async function platformAudit(sql: Sql, actorId: string, action: string, target: string, reason: string, result: string) {
  await sql`
    insert into platform_audit (id, actor_id, action, target, reason, result)
    values (${id()}, ${actorId}, ${action}, ${target}, ${reason.slice(0, 500)}, ${result.slice(0, 200)})
  `;
}

const platformHits = new Map<string, number[]>();

function platformRate(userId: string) {
  const now = Date.now();
  const recent = (platformHits.get(userId) ?? []).filter((stamp) => now - stamp < 60_000);
  if (recent.length >= 30) fail("Too many platform actions. Wait a minute and try again.");
  recent.push(now);
  platformHits.set(userId, recent);
}

async function flagEnabled(sql: Sql, key: string) {
  const rows = await sql<{ enabled: unknown }>`select enabled from feature_flags where key = ${key}`;
  if (!rows[0]) return true;
  return flag(rows[0].enabled);
}

async function supportFor(sql: Sql, userId: string, orgId: string) {
  const rows = await sql<{ id: string; reason: string; expires_at: unknown }>`
    select id, reason, expires_at from support_sessions
    where actor_id = ${userId} and org_id = ${orgId} and ended_at is null and expires_at > now()
    order by created_at desc limit 1
  `;
  return rows[0] ?? null;
}

const SUPER_EMAIL = "super@sociola.app";
const SUPER_PASSWORD = "SociolaAdmin1";

/**
 * Create a password login. `verified` is only for local demo seeds: a login
 * made for someone else starts unverified, so its owner proves the address
 * with an emailed code, which also drops the password chosen for them.
 */
async function ensureLogin(sql: Sql, email: string, name: string, password: string, verified = false) {
  const existing = await sql<{ id: string }>`select id from "user" where lower(email) = lower(${email})`;
  if (existing[0]) return existing[0].id;
  const { hashPassword } = await import("better-auth/crypto");
  const userId = id();
  const now = new Date().toISOString();
  const hashed = await hashPassword(password);
  await sql`
    insert into "user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
    values (${userId}, ${name}, ${email}, ${verified}, ${now}, ${now})
  `;
  await sql`
    insert into "account" (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
    values (${id()}, ${userId}, 'credential', ${userId}, ${hashed}, ${now}, ${now})
  `;
  return userId;
}

/** Verified emails listed in `PLATFORM_ADMIN_EMAILS` (comma-separated) become super admins. */
function configuredPlatformAdmins() {
  return (process.env.PLATFORM_ADMIN_EMAILS ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.includes("@"));
}

async function ensurePlatformAdmin(sql: Sql, userId: string) {
  if (isLocalDev()) {
    await ensureLogin(sql, "admin@sociola.app", "Admin", "SociolaAdmin1", true);
    const superId = await ensureLogin(sql, SUPER_EMAIL, "Super admin", SUPER_PASSWORD, true);
    await sql`
      insert into platform_admins (user_id) values (${superId})
      on conflict (user_id) do nothing
    `;
  }
  const admins = configuredPlatformAdmins();
  if (!admins.length) return;
  const rows = await sql<{ email: string; verified: unknown }>`
    select email, "emailVerified" as verified from "user" where id = ${userId}
  `;
  const user = rows[0];
  if (!user || !flag(user.verified) || !admins.includes(user.email.trim().toLowerCase())) return;
  await sql`
    insert into platform_admins (user_id, role) values (${userId}, 'super')
    on conflict (user_id) do nothing
  `;
}

async function grantsFor(sql: Sql, orgId: string) {
  const rows = await sql<{ role: string; permission: string; allowed: unknown }>`
    select role, permission, allowed from role_access where org_id = ${orgId}
  `;
  return rows.map((grant) => ({ role: grant.role, permission: grant.permission, allowed: flag(grant.allowed) }));
}

async function gate(sql: Sql, userId: string, orgId: string, permission: Permission): Promise<Gate> {
  const rows = await sql<{
    role: string;
    id: string;
    name: string;
    slug: string;
    plan: string;
    timezone: string;
    require_approval: unknown;
    suspended: unknown;
    owner_user_id: string;
  }>`
    select m.role, o.id, o.name, o.slug, o.plan, o.timezone, o.require_approval, o.suspended, o.owner_user_id
    from memberships m
    join organizations o on o.id = m.org_id
    where m.org_id = ${orgId} and m.user_id = ${userId} and m.status = 'active'
  `;
  const row = rows[0];
  const prole = await platformRoleOf(sql, userId);
  const support = await supportFor(sql, userId, orgId);
  if (support) {
    if (permission !== "read") fail("A support session can only read this workspace. Publishing, billing, and deletion stay blocked.");
    const orgs = await sql<{
      id: string; name: string; slug: string; plan: string; timezone: string;
      require_approval: unknown; suspended: unknown; owner_user_id: string;
    }>`select id, name, slug, plan, timezone, require_approval, suspended, owner_user_id from organizations where id = ${orgId}`;
    const org = orgs[0];
    if (!org) fail("That workspace does not exist.");
    return {
      role: "analyst",
      org: {
        id: org.id, name: org.name, slug: org.slug, plan: org.plan, timezone: org.timezone,
        requireApproval: flag(org.require_approval), suspended: flag(org.suspended), ownerUserId: org.owner_user_id,
      },
    };
  }
  if (prole === "super" || (prole && prole !== "support" && platformCan(prole, "orgs.read"))) {
    const orgs = await sql<{
      id: string; name: string; slug: string; plan: string; timezone: string;
      require_approval: unknown; suspended: unknown; owner_user_id: string;
    }>`select id, name, slug, plan, timezone, require_approval, suspended, owner_user_id from organizations where id = ${orgId}`;
    const org = orgs[0];
    if (!org) fail("That workspace does not exist.");
    if (prole !== "super" && permission !== "read") fail("This platform role can read a workspace, not change it.");
    return {
      role: prole === "super" ? "owner" : "analyst",
      org: {
        id: org.id, name: org.name, slug: org.slug, plan: org.plan, timezone: org.timezone,
        requireApproval: flag(org.require_approval), suspended: flag(org.suspended), ownerUserId: org.owner_user_id,
      },
    };
  }
  if (!row || !isRole(row.role)) fail("You do not have access to this workspace.");
  const allowed = accessFor(row.role, await grantsFor(sql, row.id));
  if (!allowed.includes(permission)) fail("Your role cannot do that.");
  const suspended = flag(row.suspended);
  if (suspended && permission !== "unsuspend" && permission !== "read") {
    fail("This workspace is paused. An owner can resume it in settings.");
  }
  return {
    role: row.role,
    org: {
      id: row.id,
      name: row.name,
      slug: row.slug,
      plan: row.plan,
      timezone: row.timezone,
      requireApproval: flag(row.require_approval),
      suspended,
      ownerUserId: row.owner_user_id,
    },
  };
}

async function audit(
  sql: Sql,
  orgId: string,
  userId: string,
  action: string,
  entity: string,
  entityId: string,
  detail: string,
) {
  await sql`
    insert into audit_logs (id, org_id, user_id, action, entity, entity_id, detail)
    values (${id()}, ${orgId}, ${userId}, ${action}, ${entity}, ${entityId}, ${detail})
  `;
}

async function memberIds(sql: Sql, orgId: string, roles: string[]): Promise<string[]> {
  const rows = await sql<{ user_id: string; role: string }>`
    select user_id, role from memberships
    where org_id = ${orgId} and status = 'active' and user_id is not null
  `;
  return rows.filter((row) => row.user_id && roles.includes(row.role)).map((row) => row.user_id);
}

async function notify(sql: Sql, orgId: string, userIds: string[], title: string, body: string) {
  for (const userId of [...new Set(userIds)]) {
    await sql`
      insert into notifications (id, org_id, user_id, title, body)
      values (${id()}, ${orgId}, ${userId}, ${title}, ${body})
    `;
  }
}

async function notifyChats(sql: Sql, orgId: string, title: string, body: string, only?: "slack" | "teams") {
  const rows = await sql<{ provider: string; webhook_url: string }>`
    select provider, webhook_url from chat_hooks where org_id = ${orgId}
  `;
  for (const row of rows) {
    if (only && row.provider !== only) continue;
    const text = `${title}\n${body}`.slice(0, 3000);
    const payload = row.provider === "slack"
      ? { text: `Sociola — ${text}` }
      : {
          type: "message",
          attachments: [{
            contentType: "application/vnd.microsoft.card.adaptive",
            content: {
              $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
              type: "AdaptiveCard",
              version: "1.4",
              body: [
                { type: "TextBlock", text: "Sociola", weight: "Bolder", wrap: true },
                { type: "TextBlock", text, wrap: true },
              ],
            },
          }],
        };
    try {
      const res = await fetch(row.webhook_url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) console.log(JSON.stringify({ event: "chat.failed", provider: row.provider, status: res.status }));
    } catch (error) {
      console.log(JSON.stringify({ event: "chat.failed", provider: row.provider, error: error instanceof Error ? error.message : "failed" }));
    }
  }
}

function chatWebhook(provider: string, raw: string) {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return "";
  }
  if (url.protocol !== "https:" || url.username || url.password) return "";
  const host = url.hostname.toLowerCase();
  if (provider === "slack") {
    return host === "hooks.slack.com" && url.pathname.startsWith("/services/") ? url.toString() : "";
  }
  if (provider === "teams") {
    const allowed = host.endsWith(".webhook.office.com") || host === "webhook.office.com" || host.endsWith(".powerplatform.com") || host.endsWith(".logic.azure.com") || host.endsWith(".powerautomate.com");
    return allowed ? url.toString() : "";
  }
  return "";
}

async function runAutomations(sql: Sql, orgId: string, trigger: string, detail: string) {
  if (!(await flagEnabled(sql, "automations"))) return;
  const rules = await sql<{ id: string; name: string }>`
    select id, name from automations where org_id = ${orgId} and enabled = true and trigger = ${trigger}
  `;
  if (rules.length === 0) return;
  const targets = await memberIds(sql, orgId, ["owner", "admin", "manager"]);
  for (const rule of rules) {
    await sql`
      insert into automation_runs (id, automation_id, org_id, status, detail)
      values (${id()}, ${rule.id}, ${orgId}, 'notified', ${detail.slice(0, 500)})
    `;
    await notify(sql, orgId, targets, rule.name, detail.slice(0, 280));
  }
}

async function usageAmount(sql: Sql, orgId: string, metric: string): Promise<number> {
  const period = periodKey();
  const rows = await sql<{ amount: unknown }>`
    select amount from usage_counters where org_id = ${orgId} and metric = ${metric} and period = ${period}
  `;
  return num(rows[0]?.amount);
}

async function bump(sql: Sql, orgId: string, metric: string, by = 1) {
  const period = periodKey();
  await sql`
    insert into usage_counters (org_id, metric, period, amount)
    values (${orgId}, ${metric}, ${period}, ${by})
    on conflict (org_id, metric, period) do update set amount = usage_counters.amount + ${by}
  `;
}

async function countOf(sql: Sql, text: string, orgId: string): Promise<number> {
  const rows = await sql.query<{ n: unknown }>(text, [orgId]);
  return num(rows[0]?.n);
}

type VariantIn = {
  provider: string;
  accountId: string | null;
  caption: string;
  title: string;
  altText: string;
  mediaIds: string[];
};

function variantList(value: unknown): VariantIn[] {
  if (!Array.isArray(value)) return [];
  const out: VariantIn[] = [];
  for (const item of value.slice(0, 9)) {
    const row = rec(item);
    const provider = clip(row.provider, 40);
    if (!providerById(provider)) continue;
    const mediaIds = Array.isArray(row.mediaIds)
      ? row.mediaIds.filter((entry): entry is string => typeof entry === "string").slice(0, 10)
      : [];
    out.push({
      provider,
      accountId: typeof row.accountId === "string" && row.accountId ? row.accountId : null,
      caption: clip(row.caption, 70000),
      title: clip(row.title, 300),
      altText: clip(row.altText, 2000),
      mediaIds,
    });
  }
  return out;
}

async function notifyJoined(sql: Sql, orgId: string, person: { email: string; name: string; role: string }) {
  const orgs = await sql<{ name: string }>`select name from organizations where id = ${orgId}`;
  const workspace = orgs[0]?.name || "a workspace";
  const people = await sql<{ email: string }>`
    select distinct u.email
    from memberships m
    join "user" u on u.id = m.user_id
    where m.org_id = ${orgId} and m.status = 'active' and m.role in ('owner', 'admin')
      and lower(u.email) <> lower(${person.email})
  `;
  const { sendJoinedMail } = await import("@/lib/auth/mail.server");
  for (const admin of people) {
    if (!admin.email) continue;
    try {
      await sendJoinedMail({ to: admin.email, workspace, name: person.name || person.email, email: person.email, role: person.role });
    } catch {
      /* The membership is already saved. */
    }
  }
  const name = person.name || person.email;
  await notifyChats(sql, orgId, `${name} joined`, `${name} (${person.email}) joined ${workspace} as ${person.role}.`);
}

async function caller(sql: Sql, userId: string) {
  const rows = await sql<{ id: string; email: string; name: string; verified: unknown }>`
    select id, email, name, "emailVerified" as verified from "user" where id = ${userId}
  `;
  const row = rows[0];
  if (!row) return { id: userId, email: "", name: "Member", verified: false };
  return { id: row.id, email: row.email, name: row.name, verified: flag(row.verified) };
}

async function ensureWorkspace(sql: Sql, userId: string) {
  const user = await caller(sql, userId);
  // Invites are matched by email, so only an address the person has proven
  // with a code may claim one.
  if (user.email && user.verified) {
    const invites = await sql<{ id: string; org_id: string; role: string }>`
      select id, org_id, role from memberships
      where status = 'invited' and user_id is null and lower(email) = lower(${user.email})
    `;
    for (const invite of invites) {
      const existing = await sql<{ id: string }>`
        select id from memberships where org_id = ${invite.org_id} and user_id = ${userId} and status = 'active'
      `;
      if (existing[0]) {
        await sql`delete from memberships where id = ${invite.id}`;
      } else {
        await sql`
          update memberships set user_id = ${userId}, status = 'active', email = ${user.email}
          where id = ${invite.id}
        `;
        await notifyJoined(sql, invite.org_id, { email: user.email, name: user.name, role: invite.role || "editor" });
      }
    }
    await sql`
      update memberships set email = ${user.email}
      where user_id = ${userId} and (email is null or email = '')
    `;
  }
  const found = await sql<{ org_id: string }>`
    select org_id from memberships where user_id = ${userId} and status = 'active'
  `;
  if (found.length > 0) return;
  const orgId = id();
  const brandId = id();
  const name = user.name ? `${user.name}'s workspace` : "Workspace";
  await sql`
    insert into organizations (id, name, slug, owner_user_id, timezone)
    values (${orgId}, ${name.slice(0, 80)}, ${"w-" + orgId.slice(0, 8)}, ${userId}, 'America/Toronto')
  `;
  await sql`
    insert into memberships (id, org_id, user_id, email, role, status)
    values (${id()}, ${orgId}, ${userId}, ${user.email}, 'owner', 'active')
  `;
  await sql`
    insert into brands (id, org_id, name, voice)
    values (${brandId}, ${orgId}, 'Primary brand', '')
  `;
  await audit(sql, orgId, userId, "workspace.created", "organization", orgId, "Workspace opened");
}

async function sweep(sql: Sql, orgId: string, userId: string) {
  const started = Date.now();
  await sql`
    update publish_jobs
    set state = 'ambiguous',
        detail = 'The worker stopped while this job was locked. It was not sent again.',
        lock_token = null,
        updated_at = now()
    where org_id = ${orgId} and state = 'locked' and locked_at < now() - interval '2 minutes'
  `;
  await sql`
    update posts set status = 'ambiguous', updated_at = now()
    where org_id = ${orgId} and status = 'publishing'
      and id in (select post_id from publish_jobs where org_id = ${orgId} and state = 'ambiguous')
  `;
  await sql`
    update posts set status = 'scheduled', updated_at = now()
    where org_id = ${orgId} and status = 'publishing' and updated_at < now() - interval '2 minutes'
      and id not in (select post_id from publish_jobs where org_id = ${orgId} and state in ('ambiguous', 'locked'))
  `;
  if (!(await flagEnabled(sql, "publishing"))) return 0;
  const due = await sql<{ id: string; scheduled_at: unknown }>`
    update posts set status = 'publishing', updated_at = now()
    where org_id = ${orgId} and status = 'scheduled' and scheduled_at is not null and scheduled_at <= now()
    returning id, scheduled_at
  `;
  for (const post of due) {
    const variants = await sql<{ provider: string; caption: string; account_id: string | null }>`
      select provider, caption, account_id from post_variants where post_id = ${post.id} and org_id = ${orgId}
    `;
    const stamp = asIso(post.scheduled_at) ?? "none";
    const { publishVariant } = await import("@/lib/sociola/networks.server");
    const outcomes: string[] = [];
    const work = variants.length ? variants : [{ provider: "none", caption: "", account_id: null }];
    for (const variant of work) {
      const key = `${post.id}:${variant.provider}:${stamp}`;
      // A retry or a new time makes a new key, so first look at earlier runs
      // for this network: never send again where one was accepted, or where
      // one is unconfirmed or still in flight (a person decides those).
      const earlier = await sql<{ state: string }>`
        select state from publish_jobs
        where org_id = ${orgId} and post_id = ${post.id} and provider = ${variant.provider}
          and idempotency_key <> ${key} and state in ('sent', 'ambiguous', 'locked')
        order by case state when 'sent' then 0 else 1 end
        limit 1
      `;
      if (earlier[0]) {
        outcomes.push(earlier[0].state === "sent" ? "sent" : "ambiguous");
        continue;
      }
      await sql`
        insert into publish_jobs (id, org_id, post_id, provider, idempotency_key, state)
        values (${id()}, ${orgId}, ${post.id}, ${variant.provider}, ${key}, 'queued')
        on conflict (idempotency_key) do nothing
      `;
      const existing = await sql<{ state: string }>`
        select state from publish_jobs where idempotency_key = ${key}
      `;
      const prior = existing[0]?.state ?? "queued";
      if (prior === "sent" || prior === "not_sent" || prior === "ambiguous" || prior === "dead" || prior === "closed") {
        outcomes.push(prior);
        continue;
      }
      const token = id();
      const claimed = await sql<{ attempts: number }>`
        update publish_jobs
        set state = 'locked', lock_token = ${token}, locked_at = now(), attempts = attempts + 1, updated_at = now()
        where idempotency_key = ${key} and org_id = ${orgId} and state in ('queued', 'failed') and attempts < 3
        returning attempts
      `;
      if (!claimed[0]) {
        outcomes.push(prior);
        continue;
      }
      const result = variant.provider === "none"
        ? { outcome: "not_sent" as const, detail: "No network variant was attached. Nothing was sent." }
        : await publishVariant(sql, orgId, {
            provider: variant.provider,
            caption: variant.caption ?? "",
            accountId: variant.account_id,
          });
      let next: string = result.outcome;
      if (next === "failed" && claimed[0].attempts >= 3) next = "dead";
      await sql`
        update publish_jobs
        set state = ${next}, detail = ${result.detail}, lock_token = null, updated_at = now()
        where idempotency_key = ${key} and lock_token = ${token}
      `;
      await sql`
        insert into publish_attempts (id, post_id, org_id, provider, idempotency_key, outcome, detail)
        values (${id()}, ${post.id}, ${orgId}, ${variant.provider}, ${`${key}:${claimed[0].attempts}`}, ${next}, ${result.detail})
        on conflict (idempotency_key) do nothing
      `;
      outcomes.push(next);
    }
    const status = outcomes.some((item) => item === "ambiguous")
      ? "ambiguous"
      : outcomes.some((item) => item === "dead" || item === "failed")
        ? "failed"
        : outcomes.some((item) => item === "sent")
          ? "published"
          : "sandbox_recorded";
    await sql`
      update posts set status = ${status}, updated_at = now()
      where id = ${post.id} and org_id = ${orgId} and status = 'publishing'
    `;
    if (status === "published") {
      await audit(sql, orgId, userId, "publish.sent", "post", post.id, "A connected network accepted the post.");
    } else if (status === "failed") {
      await audit(sql, orgId, userId, "publish.failed", "post", post.id, "A connected network rejected the post.");
      await runAutomations(sql, orgId, "publish_failed", "A queued post was rejected by a network.");
      await notifyChats(sql, orgId, "Queued post failed", "A connected network rejected a post. Nothing else was sent.");
    } else if (status === "ambiguous") {
      await audit(sql, orgId, userId, "publish.ambiguous", "post", post.id, "The network did not confirm the post. It was not sent again.");
    } else {
      await audit(sql, orgId, userId, "publish.sandbox", "post", post.id, "Sandbox record stored. No network request was sent.");
      await runAutomations(sql, orgId, "sandbox_recorded", "A queued post was recorded in the sandbox. It was not published.");
    }
  }
  console.log(JSON.stringify({ event: "publish.sweep", orgId, due: due.length, ms: Date.now() - started }));
  return due.length;
}

export type Member = {
  id: string;
  userId: string | null;
  email: string;
  name: string;
  role: string;
  status: string;
};
export type Brand = {
  id: string;
  name: string;
  industry: string;
  audience: string;
  voice: string;
  guidelines: string;
  isSample: boolean;
};
export type Account = {
  id: string;
  brandId: string | null;
  provider: string;
  handle: string;
  displayName: string;
  status: string;
  isSample: boolean;
};
export type Post = {
  id: string;
  brandId: string | null;
  campaignId: string | null;
  status: string;
  masterCaption: string;
  notes: string;
  tags: string;
  scheduledAt: string | null;
  timezone: string;
  isSample: boolean;
  createdBy: string;
  updatedAt: string;
  createdAt: string;
};
export type Variant = {
  id: string;
  postId: string;
  provider: string;
  accountId: string | null;
  caption: string;
  title: string;
  altText: string;
  mediaIds: string[];
};
export type Campaign = {
  id: string;
  brandId: string | null;
  name: string;
  objective: string;
  audience: string;
  startsOn: string | null;
  endsOn: string | null;
  budgetCents: number;
  kpiName: string;
  kpiTarget: string;
  kpiActual: string;
  notes: string;
  status: string;
  isSample: boolean;
};
export type MediaMeta = {
  id: string;
  name: string;
  mime: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  alt: string;
  folder: string;
  tags: string;
  licenseNote: string;
  expiresOn: string | null;
  storageNote: string;
  isSample: boolean;
  hasFile: boolean;
};
export type Boot = {
  orgs: { id: string; name: string; role: string }[];
  org: Gate["org"];
  role: Role;
  members: Member[];
  brands: Brand[];
  accounts: Account[];
  posts: Post[];
  variants: Variant[];
  campaigns: Campaign[];
  media: MediaMeta[];
  automations: { id: string; name: string; trigger: string; enabled: boolean }[];
  runs: { id: string; name: string; status: string; detail: string; createdAt: string }[];
  threads: {
    id: string;
    provider: string;
    author: string;
    subject: string;
    status: string;
    assigneeUserId: string | null;
    labels: string;
    isSample: boolean;
    updatedAt: string;
  }[];
  replies: { id: string; title: string; body: string }[];
  templates: { id: string; name: string; body: string; providers: string }[];
  notifications: { id: string; title: string; body: string; read: boolean; createdAt: string }[];
  audit: { id: string; action: string; entity: string; detail: string; createdAt: string; userId: string }[];
  listening: { id: string; keyword: string; note: string }[];
  aiRuns: { id: string; kind: string; output: string; createdAt: string }[];
  usage: { posts: number; ai: number; images: number; mediaBytes: number };
  counts: { brands: number; accounts: number; members: number };
  aiAvailable: boolean;
  aiProvider: "gemini" | null;
  chats: { slack: boolean; teams: boolean };
  access: { role: string; permission: string; allowed: boolean }[];
  platformAdmin: boolean;
  platformRole: string | null;
  support: { id: string; orgId: string; orgName: string; reason: string; expiresAt: string } | null;
  plan: (typeof PLANS)[PlanId];
};

function mapPost(row: Record<string, unknown>): Post {
  return {
    id: String(row.id),
    brandId: row.brand_id ? String(row.brand_id) : null,
    campaignId: row.campaign_id ? String(row.campaign_id) : null,
    status: String(row.status),
    masterCaption: String(row.master_caption ?? ""),
    notes: String(row.notes ?? ""),
    tags: String(row.tags ?? ""),
    scheduledAt: asIso(row.scheduled_at),
    timezone: String(row.timezone ?? "UTC"),
    isSample: flag(row.is_sample),
    createdBy: String(row.created_by ?? ""),
    updatedAt: asIso(row.updated_at) ?? new Date().toISOString(),
    createdAt: asIso(row.created_at) ?? new Date().toISOString(),
  };
}

export const bootstrap = createServerFn({ method: "POST" })
  .validator((input: { orgId?: string | null }) => ({
    orgId: typeof input?.orgId === "string" ? input.orgId : null,
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Boot> => {
    const sql = await getSql();
    await ensurePlatformAdmin(sql, context.userId);
    await ensureWorkspace(sql, context.userId);
    const prole = await platformRoleOf(sql, context.userId);
    const seeAll = prole === "super" || (Boolean(prole) && prole !== "support" && platformCan(prole, "orgs.read"));
    const orgs = seeAll
      ? await sql<{ org_id: string; name: string; role: string }>`
          select id as org_id, name, ${prole === "super" ? "owner" : "analyst"} as role from organizations order by created_at
        `
      : await sql<{ org_id: string; name: string; role: string }>`
          select m.org_id, o.name, m.role
          from memberships m join organizations o on o.id = m.org_id
          where m.user_id = ${context.userId} and m.status = 'active'
          order by o.created_at
        `;
    const openSupport = await sql<{ id: string; org_id: string; name: string; reason: string; expires_at: unknown }>`
      select s.id, s.org_id, o.name, s.reason, s.expires_at
      from support_sessions s join organizations o on o.id = s.org_id
      where s.actor_id = ${context.userId} and s.ended_at is null and s.expires_at > now()
      order by s.created_at desc limit 1
    `;
    if (openSupport[0] && !orgs.some((org) => org.org_id === openSupport[0].org_id)) {
      orgs.push({ org_id: openSupport[0].org_id, name: openSupport[0].name, role: "analyst" });
    }
    const chosen = orgs.find((org) => org.org_id === data.orgId) ?? orgs[0];
    if (!chosen || !isRole(chosen.role)) fail("You do not have access to this workspace.");
    const access = await gate(sql, context.userId, chosen.org_id, "read");
    await sweep(sql, access.org.id, context.userId);
    const orgId = access.org.id;
    const members = await sql<Record<string, unknown>>`
          select m.id, m.user_id, m.email, m.role, m.status, u.name as user_name, u.email as user_email
          from memberships m
          left join "user" u on u.id = m.user_id
          where m.org_id = ${orgId}
          order by m.created_at
        `;
    const brands = await sql<Record<string, unknown>>`select * from brands where org_id = ${orgId} order by created_at`;
    const accounts = await sql<Record<string, unknown>>`select * from social_accounts where org_id = ${orgId} order by created_at`;
    const posts = await sql<Record<string, unknown>>`
          select * from posts where org_id = ${orgId}
          order by coalesce(scheduled_at, updated_at) desc limit 300
        `;
    const variants = await sql<Record<string, unknown>>`select * from post_variants where org_id = ${orgId}`;
    const campaigns = await sql<Record<string, unknown>>`select * from campaigns where org_id = ${orgId} order by created_at desc`;
    const media = await sql<Record<string, unknown>>`
          select id, name, mime, size_bytes, width, height, alt, folder, tags, license_note, expires_on,
                 storage_note, is_sample, (data_url is not null) as has_file
          from media_assets where org_id = ${orgId} order by created_at desc limit 80
        `;
    const automations = await sql<Record<string, unknown>>`select * from automations where org_id = ${orgId} order by created_at`;
    const runs = await sql<Record<string, unknown>>`
          select r.id, r.status, r.detail, r.created_at, a.name
          from automation_runs r join automations a on a.id = r.automation_id
          where r.org_id = ${orgId} order by r.created_at desc limit 20
        `;
    const threads = await sql<Record<string, unknown>>`
          select * from inbox_threads where org_id = ${orgId} order by updated_at desc limit 100
        `;
    const replies = await sql<Record<string, unknown>>`select id, title, body from saved_replies where org_id = ${orgId} order by created_at`;
    const templates = await sql<Record<string, unknown>>`select id, name, body, providers from content_templates where org_id = ${orgId} order by created_at`;
    const notifications = await sql<Record<string, unknown>>`
          select * from notifications where org_id = ${orgId} and user_id = ${context.userId}
          order by created_at desc limit 20
        `;
    const auditRows = await sql<Record<string, unknown>>`
          select * from audit_logs where org_id = ${orgId} order by created_at desc limit 40
        `;
    const listening = await sql<Record<string, unknown>>`select id, keyword, note from listening_queries where org_id = ${orgId} order by created_at`;
    const aiRuns = await sql<Record<string, unknown>>`
          select id, kind, output, created_at from ai_runs where org_id = ${orgId}
          order by created_at desc limit 8
        `;
    const mediaBytes = await countOf(
      sql,
      "select coalesce(sum(size_bytes), 0) as n from media_assets where org_id = $1 and data_url is not null",
      orgId,
    );
    const plan = planById(access.org.plan);
    return {
      orgs: orgs.map((org) => ({ id: org.org_id, name: org.name, role: org.role })),
      org: access.org,
      role: access.role,
      platformAdmin: Boolean(prole),
      platformRole: prole,
      support: openSupport[0]
        ? {
            id: openSupport[0].id,
            orgId: openSupport[0].org_id,
            orgName: openSupport[0].name,
            reason: openSupport[0].reason,
            expiresAt: asIso(openSupport[0].expires_at) ?? "",
          }
        : null,
      members: members.map((row) => ({
        id: String(row.id),
        userId: row.user_id ? String(row.user_id) : null,
        email: String(row.user_email || row.email || ""),
        name: String(row.user_name || row.email || "Invite"),
        role: String(row.role),
        status: String(row.status),
      })),
      brands: brands.map((row) => ({
        id: String(row.id),
        name: String(row.name),
        industry: String(row.industry ?? ""),
        audience: String(row.audience ?? ""),
        voice: String(row.voice ?? ""),
        guidelines: String(row.guidelines ?? ""),
        isSample: flag(row.is_sample),
      })),
      accounts: accounts.map((row) => ({
        id: String(row.id),
        brandId: row.brand_id ? String(row.brand_id) : null,
        provider: String(row.provider),
        handle: String(row.handle),
        displayName: String(row.display_name),
        status: String(row.status),
        isSample: flag(row.is_sample),
      })),
      posts: posts.map(mapPost),
      variants: variants.map((row) => ({
        id: String(row.id),
        postId: String(row.post_id),
        provider: String(row.provider),
        accountId: row.account_id ? String(row.account_id) : null,
        caption: String(row.caption ?? ""),
        title: String(row.title ?? ""),
        altText: String(row.alt_text ?? ""),
        mediaIds: String(row.media_ids ?? "").split(",").filter(Boolean),
      })),
      campaigns: campaigns.map((row) => ({
        id: String(row.id),
        brandId: row.brand_id ? String(row.brand_id) : null,
        name: String(row.name),
        objective: String(row.objective ?? ""),
        audience: String(row.audience ?? ""),
        startsOn: asDay(row.starts_on),
        endsOn: asDay(row.ends_on),
        budgetCents: num(row.budget_cents),
        kpiName: String(row.kpi_name ?? ""),
        kpiTarget: String(row.kpi_target ?? ""),
        kpiActual: String(row.kpi_actual ?? ""),
        notes: String(row.notes ?? ""),
        status: String(row.status),
        isSample: flag(row.is_sample),
      })),
      media: media.map((row) => ({
        id: String(row.id),
        name: String(row.name),
        mime: String(row.mime),
        sizeBytes: num(row.size_bytes),
        width: row.width == null ? null : num(row.width),
        height: row.height == null ? null : num(row.height),
        alt: String(row.alt ?? ""),
        folder: String(row.folder ?? "Library"),
        tags: String(row.tags ?? ""),
        licenseNote: String(row.license_note ?? ""),
        expiresOn: asDay(row.expires_on),
        storageNote: String(row.storage_note ?? ""),
        isSample: flag(row.is_sample),
        hasFile: flag(row.has_file),
      })),
      automations: automations.map((row) => ({
        id: String(row.id),
        name: String(row.name),
        trigger: String(row.trigger),
        enabled: flag(row.enabled),
      })),
      runs: runs.map((row) => ({
        id: String(row.id),
        name: String(row.name ?? ""),
        status: String(row.status),
        detail: String(row.detail ?? ""),
        createdAt: asIso(row.created_at) ?? "",
      })),
      threads: threads.map((row) => ({
        id: String(row.id),
        provider: String(row.provider),
        author: String(row.author),
        subject: String(row.subject ?? ""),
        status: String(row.status),
        assigneeUserId: row.assignee_user_id ? String(row.assignee_user_id) : null,
        labels: String(row.labels ?? ""),
        isSample: flag(row.is_sample),
        updatedAt: asIso(row.updated_at) ?? "",
      })),
      replies: replies.map((row) => ({ id: String(row.id), title: String(row.title), body: String(row.body) })),
      templates: templates.map((row) => ({
        id: String(row.id),
        name: String(row.name),
        body: String(row.body),
        providers: String(row.providers ?? ""),
      })),
      notifications: notifications.map((row) => ({
        id: String(row.id),
        title: String(row.title),
        body: String(row.body),
        read: flag(row.read),
        createdAt: asIso(row.created_at) ?? "",
      })),
      audit: auditRows.map((row) => ({
        id: String(row.id),
        action: String(row.action),
        entity: String(row.entity),
        detail: String(row.detail ?? ""),
        createdAt: asIso(row.created_at) ?? "",
        userId: String(row.user_id),
      })),
      listening: listening.map((row) => ({ id: String(row.id), keyword: String(row.keyword), note: String(row.note ?? "") })),
      aiRuns: aiRuns.map((row) => ({
        id: String(row.id),
        kind: String(row.kind),
        output: String(row.output ?? "").slice(0, 4000),
        createdAt: asIso(row.created_at) ?? "",
      })),
      usage: {
        posts: await usageAmount(sql, orgId, "posts"),
        ai: await usageAmount(sql, orgId, "ai"),
        images: await usageAmount(sql, orgId, "images"),
        mediaBytes,
      },
      counts: {
        brands: brands.filter((row) => !flag(row.is_sample)).length,
        accounts: accounts.filter((row) => String(row.status) === "sandbox" && !flag(row.is_sample)).length,
        members: members.filter((row) => String(row.status) !== "removed").length,
      },
      aiAvailable: Boolean(process.env.GEMINI_API_KEY?.trim()),
      aiProvider: process.env.GEMINI_API_KEY?.trim() ? "gemini" : null,
      chats: {
        slack: (await sql<{ provider: string }>`select provider from chat_hooks where org_id = ${orgId} and provider = 'slack'`).length > 0,
        teams: (await sql<{ provider: string }>`select provider from chat_hooks where org_id = ${orgId} and provider = 'teams'`).length > 0,
      },
      access: await grantsFor(sql, orgId),
      plan,
    };
  });

type Result = { ok: true; id?: string; warnings?: string[]; reset?: boolean } | { ok: false; error: string };

async function ownedBrand(sql: Sql, orgId: string, brandId: string | null) {
  if (!brandId) return null;
  const rows = await sql<{ id: string }>`select id from brands where id = ${brandId} and org_id = ${orgId}`;
  if (!rows[0]) fail("That brand is not in this workspace.");
  return brandId;
}

async function reviewSaved(
  sql: Sql,
  orgId: string,
  variants: VariantIn[],
  forPublish: boolean,
): Promise<{ errors: string[]; warnings: string[] }> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();
  for (const variant of variants) {
    if (seen.has(variant.provider)) errors.push("Each network can appear once.");
    seen.add(variant.provider);
    if (variant.accountId) {
      const accounts = await sql<{ id: string; provider: string; status: string }>`
        select id, provider, status from social_accounts where id = ${variant.accountId} and org_id = ${orgId}
      `;
      const account = accounts[0];
      if (!account || account.provider !== variant.provider) errors.push("The selected account does not match the network.");
      else if (account.status !== "sandbox" && account.status !== "connected") errors.push("That account is disconnected.");
    }
    const media = [];
    for (const mediaId of variant.mediaIds) {
      const rows = await sql<{ mime: string; width: number | null; height: number | null }>`
        select mime, width, height from media_assets where id = ${mediaId} and org_id = ${orgId}
      `;
      if (!rows[0]) {
        errors.push("An attached file is not in this workspace.");
        continue;
      }
      media.push({ mime: rows[0].mime, width: rows[0].width, height: rows[0].height });
    }
    const review = reviewVariant({
      provider: variant.provider,
      caption: variant.caption,
      title: variant.title,
      altText: variant.altText,
      media,
      forPublish,
    });
    errors.push(...review.errors);
    warnings.push(...review.warnings);
  }
  return { errors, warnings };
}

/** The saved network variants of a post, in the shape `reviewSaved` checks. */
async function savedVariants(sql: Sql, orgId: string, postId: string): Promise<VariantIn[]> {
  const rows = await sql<{ provider: string; account_id: string | null; caption: string; title: string; alt_text: string; media_ids: string }>`
    select provider, account_id, caption, title, alt_text, media_ids from post_variants where post_id = ${postId} and org_id = ${orgId}
  `;
  return rows.map((row) => ({
    provider: row.provider,
    accountId: row.account_id || null,
    caption: row.caption ?? "",
    title: row.title ?? "",
    altText: row.alt_text ?? "",
    mediaIds: (row.media_ids ?? "").split(",").filter(Boolean),
  }));
}

/** Why a saved post cannot be queued as it stands, or `null`. Same checks as `savePost`. */
async function queueProblem(sql: Sql, orgId: string, postId: string): Promise<string | null> {
  const variants = await savedVariants(sql, orgId, postId);
  if (variants.length === 0) return "Choose at least one network.";
  const review = await reviewSaved(sql, orgId, variants, true);
  return review.errors[0] ?? null;
}

export const savePost = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = rec(input);
    const intent = row.intent === "submit" || row.intent === "schedule" ? row.intent : "draft";
    return {
      orgId: clip(row.orgId, 80),
      id: clip(row.id, 80) || null,
      brandId: clip(row.brandId, 80) || null,
      campaignId: clip(row.campaignId, 80) || null,
      masterCaption: clip(row.masterCaption, 70000),
      notes: clip(row.notes, 4000),
      tags: clip(row.tags, 400),
      variants: variantList(row.variants),
      intent,
      scheduledAt: clip(row.scheduledAt, 40) || null,
    };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const permission: Permission = data.intent === "schedule" ? "schedule" : "write";
    const access = await gate(sql, context.userId, data.orgId, permission);
    if (data.variants.length === 0) return { ok: false, error: "Choose at least one network." };
    await ownedBrand(sql, access.org.id, data.brandId);
    if (data.campaignId) {
      const rows = await sql`select id from campaigns where id = ${data.campaignId} and org_id = ${access.org.id}`;
      if (!rows[0]) return { ok: false, error: "That campaign is not in this workspace." };
    }
    const publishing = data.intent === "schedule" || data.intent === "submit";
    const review = await reviewSaved(sql, access.org.id, data.variants, data.intent === "schedule");
    if (publishing && review.errors.length) return { ok: false, error: review.errors[0] };
    let scheduledIso: string | null = null;
    if (data.intent === "schedule") {
      if (!data.scheduledAt) return { ok: false, error: "Choose a date and time." };
      try {
        scheduledIso = zonedLocalToIso(data.scheduledAt, access.org.timezone);
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : "Enter a date and time." };
      }
      const bypass = access.role === "owner" || access.role === "admin";
      if (access.org.requireApproval && !bypass) {
        if (!data.id) return { ok: false, error: "Submit this post for approval before scheduling." };
        const current = await sql<{ status: string }>`
          select status from posts where id = ${data.id} and org_id = ${access.org.id}
        `;
        if (current[0]?.status !== "approved" && current[0]?.status !== "scheduled" && current[0]?.status !== "failed") {
          return { ok: false, error: "This workspace requires approval before scheduling." };
        }
      }
    }
    let existingStatus = "";
    if (data.id) {
      const rows = await sql<{ status: string; is_sample: unknown }>`
        select status, is_sample from posts where id = ${data.id} and org_id = ${access.org.id}
      `;
      if (!rows[0]) return { ok: false, error: "Post not found." };
      if (rows[0].status === "sandbox_recorded") {
        return { ok: false, error: "This sandbox record is locked. Duplicate it to start a new draft." };
      }
      existingStatus = rows[0].status;
    }
    let status = "draft";
    if (data.intent === "submit") status = "pending_approval";
    if (data.intent === "schedule") status = "scheduled";
    if (data.intent === "schedule" && existingStatus !== "scheduled" && existingStatus !== "failed") {
      const plan = planById(access.org.plan);
      const used = await usageAmount(sql, access.org.id, "posts");
      if (used >= plan.postsPerMonth) return { ok: false, error: `Queued posts limit reached (${plan.postsPerMonth} on this plan).` };
      await bump(sql, access.org.id, "posts");
    }
    const postId = data.id || id();
    if (!data.id) {
      await sql`
        insert into posts (
          id, org_id, brand_id, campaign_id, status, master_caption, notes, tags, scheduled_at, timezone, created_by, updated_by
        ) values (
          ${postId}, ${access.org.id}, ${data.brandId}, ${data.campaignId}, ${status}, ${data.masterCaption},
          ${data.notes}, ${data.tags}, ${scheduledIso}, ${access.org.timezone}, ${context.userId}, ${context.userId}
        )
      `;
    } else {
      await sql`
        update posts set brand_id = ${data.brandId}, campaign_id = ${data.campaignId}, status = ${status},
          master_caption = ${data.masterCaption}, notes = ${data.notes}, tags = ${data.tags},
          scheduled_at = ${data.intent === "schedule" ? scheduledIso : null}, timezone = ${access.org.timezone},
          updated_by = ${context.userId}, updated_at = now()
        where id = ${postId} and org_id = ${access.org.id}
      `;
    }
    await sql`delete from post_variants where post_id = ${postId} and org_id = ${access.org.id}`;
    for (const variant of data.variants) {
      await sql`
        insert into post_variants (id, post_id, org_id, provider, account_id, caption, title, alt_text, media_ids)
        values (
          ${id()}, ${postId}, ${access.org.id}, ${variant.provider}, ${variant.accountId}, ${variant.caption},
          ${variant.title}, ${variant.altText}, ${variant.mediaIds.join(",")}
        )
      `;
    }
    await sql`
      insert into post_versions (id, post_id, org_id, snapshot, created_by)
      values (${id()}, ${postId}, ${access.org.id}, ${JSON.stringify({ master: data.masterCaption, variants: data.variants, status })}, ${context.userId})
    `;
    const warnings = [...review.warnings];
    if (data.intent === "schedule" && scheduledIso) {
      const near = await sql<{ id: string }>`
        select id from posts where org_id = ${access.org.id} and id <> ${postId}
          and status in ('scheduled', 'sandbox_recorded') and scheduled_at is not null
          and scheduled_at > ${new Date(new Date(scheduledIso).getTime() - 1_800_000).toISOString()}
          and scheduled_at < ${new Date(new Date(scheduledIso).getTime() + 1_800_000).toISOString()}
      `;
      if (near[0]) warnings.push("Another post is queued within 30 minutes.");
      if (access.org.requireApproval && (access.role === "owner" || access.role === "admin") && existingStatus !== "approved") {
        warnings.push("Scheduled without a separate approval step because your role can bypass it.");
        await audit(sql, access.org.id, context.userId, "approval.bypassed", "post", postId, "Owner or admin scheduled directly.");
      }
    }
    if (data.intent === "submit") {
      await sql`
        insert into approvals (id, post_id, org_id, status, comment, actor_user_id)
        values (${id()}, ${postId}, ${access.org.id}, 'pending', ${""}, ${context.userId})
      `;
      const approvers = await memberIds(sql, access.org.id, ["owner", "admin", "manager", "approver"]);
      await notify(sql, access.org.id, approvers.filter((user) => user !== context.userId), "Approval requested", "A post is waiting for review.");
      await runAutomations(sql, access.org.id, "approval_requested", "A draft was submitted for approval.");
      await notifyChats(sql, access.org.id, "Approval requested", "A post is waiting for review. It has not been published.");
    }
    await audit(sql, access.org.id, context.userId, `post.${data.intent}`, "post", postId, status);
    return { ok: true, id: postId, warnings };
  });

export const duplicatePost = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; postId: string }) => ({ orgId: clip(input?.orgId, 80), postId: clip(input?.postId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "write");
    const posts = await sql<Record<string, unknown>>`select * from posts where id = ${data.postId} and org_id = ${access.org.id}`;
    const post = posts[0];
    if (!post) return { ok: false, error: "Post not found." };
    const copyId = id();
    await sql`
      insert into posts (id, org_id, brand_id, campaign_id, status, master_caption, notes, tags, timezone, created_by, updated_by)
      values (
        ${copyId}, ${access.org.id}, ${post.brand_id ?? null}, ${post.campaign_id ?? null}, 'draft',
        ${String(post.master_caption ?? "")}, ${String(post.notes ?? "")}, ${String(post.tags ?? "")},
        ${access.org.timezone}, ${context.userId}, ${context.userId}
      )
    `;
    const variants = await sql<Record<string, unknown>>`select * from post_variants where post_id = ${data.postId} and org_id = ${access.org.id}`;
    for (const variant of variants) {
      await sql`
        insert into post_variants (id, post_id, org_id, provider, account_id, caption, title, alt_text, media_ids)
        values (
          ${id()}, ${copyId}, ${access.org.id}, ${String(variant.provider)}, ${variant.account_id ?? null},
          ${String(variant.caption ?? "")}, ${String(variant.title ?? "")}, ${String(variant.alt_text ?? "")},
          ${String(variant.media_ids ?? "")}
        )
      `;
    }
    await audit(sql, access.org.id, context.userId, "post.duplicated", "post", copyId, "Copied to a new draft");
    return { ok: true, id: copyId };
  });

export const deletePost = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; postId: string }) => ({ orgId: clip(input?.orgId, 80), postId: clip(input?.postId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "write");
    const rows = await sql`delete from posts where id = ${data.postId} and org_id = ${access.org.id} returning id`;
    if (!rows[0]) return { ok: false, error: "Post not found." };
    await audit(sql, access.org.id, context.userId, "post.deleted", "post", data.postId, "Post deleted");
    return { ok: true };
  });

export const decideApproval = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = rec(input);
    const decision = row.decision === "approved" || row.decision === "changes" || row.decision === "rejected" ? row.decision : "changes";
    return { orgId: clip(row.orgId, 80), postId: clip(row.postId, 80), decision, comment: clip(row.comment, 2000) };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "approve");
    const posts = await sql<{ status: string; created_by: string }>`
      select status, created_by from posts where id = ${data.postId} and org_id = ${access.org.id}
    `;
    if (!posts[0]) return { ok: false, error: "Post not found." };
    if (posts[0].status !== "pending_approval") return { ok: false, error: "This post is not waiting for approval." };
    const next = data.decision === "approved" ? "approved" : data.decision === "rejected" ? "cancelled" : "changes_requested";
    await sql`update posts set status = ${next}, updated_by = ${context.userId}, updated_at = now() where id = ${data.postId} and org_id = ${access.org.id}`;
    await sql`
      insert into approvals (id, post_id, org_id, status, comment, actor_user_id)
      values (${id()}, ${data.postId}, ${access.org.id}, ${data.decision}, ${data.comment}, ${context.userId})
    `;
    if (data.comment) {
      await sql`
        insert into post_comments (id, post_id, org_id, user_id, body)
        values (${id()}, ${data.postId}, ${access.org.id}, ${context.userId}, ${data.comment})
      `;
    }
    await notify(sql, access.org.id, [posts[0].created_by], "Approval update", `A reviewer marked this post ${next.replaceAll("_", " ")}.`);
    await runAutomations(sql, access.org.id, "approval_decided", `Approval ${data.decision}.`);
    await audit(sql, access.org.id, context.userId, "approval.decided", "post", data.postId, data.decision);
    return { ok: true };
  });

export const addComment = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; postId: string; body: string }) => ({
    orgId: clip(input?.orgId, 80),
    postId: clip(input?.postId, 80),
    body: clip(input?.body, 2000),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "read");
    const grants = await grantsFor(sql, access.org.id);
    if (!can(access.role, "write", grants) && !can(access.role, "approve", grants)) fail("Your role cannot comment.");
    if (!data.body) return { ok: false, error: "Write a comment." };
    const posts = await sql`select id from posts where id = ${data.postId} and org_id = ${access.org.id}`;
    if (!posts[0]) return { ok: false, error: "Post not found." };
    await sql`
      insert into post_comments (id, post_id, org_id, user_id, body)
      values (${id()}, ${data.postId}, ${access.org.id}, ${context.userId}, ${data.body})
    `;
    return { ok: true };
  });

export const getPostExtras = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; postId: string }) => ({ orgId: clip(input?.orgId, 80), postId: clip(input?.postId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "read");
    const posts = await sql`select id from posts where id = ${data.postId} and org_id = ${access.org.id}`;
    if (!posts[0]) return { comments: [], versions: [], attempts: [] };
    const [comments, versions, attempts] = await Promise.all([
      sql<Record<string, unknown>>`
        select c.body, c.created_at, c.user_id, u.name, u.email
        from post_comments c left join "user" u on u.id = c.user_id
        where c.post_id = ${data.postId} and c.org_id = ${access.org.id} order by c.created_at
      `,
      sql<Record<string, unknown>>`
        select id, snapshot, created_at from post_versions
        where post_id = ${data.postId} and org_id = ${access.org.id} order by created_at desc limit 12
      `,
      sql<Record<string, unknown>>`
        select provider, outcome, detail, created_at from publish_attempts
        where post_id = ${data.postId} and org_id = ${access.org.id} order by created_at desc
      `,
    ]);
    return {
      comments: comments.map((row) => ({
        body: String(row.body),
        createdAt: asIso(row.created_at) ?? "",
        author: String(row.name || row.email || "Member"),
      })),
      versions: versions.map((row) => ({ id: String(row.id), snapshot: String(row.snapshot), createdAt: asIso(row.created_at) ?? "" })),
      attempts: attempts.map((row) => ({
        provider: String(row.provider),
        outcome: String(row.outcome),
        detail: String(row.detail),
        createdAt: asIso(row.created_at) ?? "",
      })),
    };
  });

export const reschedulePost = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; postId: string; scheduledAt: string }) => ({
    orgId: clip(input?.orgId, 80),
    postId: clip(input?.postId, 80),
    scheduledAt: clip(input?.scheduledAt, 40),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "schedule");
    let scheduledIso: string;
    try {
      scheduledIso = zonedLocalToIso(data.scheduledAt, access.org.timezone);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "Enter a date and time." };
    }
    const rows = await sql<{ status: string }>`select status from posts where id = ${data.postId} and org_id = ${access.org.id}`;
    if (!rows[0]) return { ok: false, error: "Post not found." };
    if (!["scheduled", "failed", "approved", "draft"].includes(rows[0].status)) {
      return { ok: false, error: "This post cannot be moved." };
    }
    if (access.org.requireApproval && access.role !== "owner" && access.role !== "admin" && !["approved", "scheduled", "failed"].includes(rows[0].status)) {
      return { ok: false, error: "Approval is required before this can be queued." };
    }
    const problem = await queueProblem(sql, access.org.id, data.postId);
    if (problem) return { ok: false, error: problem };
    // Moving a post that is already queued (or failed) does not use the plan's
    // queue allowance again; queuing a draft does, as in `savePost`.
    if (rows[0].status !== "scheduled" && rows[0].status !== "failed") {
      const plan = planById(access.org.plan);
      if ((await usageAmount(sql, access.org.id, "posts")) >= plan.postsPerMonth) {
        return { ok: false, error: `Queued posts limit reached (${plan.postsPerMonth} on this plan).` };
      }
      await bump(sql, access.org.id, "posts");
    }
    await sql`
      update posts set status = 'scheduled', scheduled_at = ${scheduledIso}, updated_at = now(), updated_by = ${context.userId}
      where id = ${data.postId} and org_id = ${access.org.id}
    `;
    await audit(sql, access.org.id, context.userId, "post.rescheduled", "post", data.postId, scheduledIso);
    return { ok: true };
  });

export const cancelPost = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; postId: string }) => ({ orgId: clip(input?.orgId, 80), postId: clip(input?.postId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "schedule");
    const rows = await sql`
      update posts set status = 'cancelled', updated_at = now(), updated_by = ${context.userId}
      where id = ${data.postId} and org_id = ${access.org.id} and status in ('scheduled', 'approved', 'pending_approval', 'failed')
      returning id
    `;
    if (!rows[0]) return { ok: false, error: "Only a queued or in-review post can be cancelled." };
    await audit(sql, access.org.id, context.userId, "post.cancelled", "post", data.postId, "Cancelled before send");
    return { ok: true };
  });

export const sweepNow = createServerFn({ method: "POST" })
  .validator((input: { orgId: string }) => ({ orgId: clip(input?.orgId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "read");
    const count = await sweep(sql, access.org.id, context.userId);
    return { ok: true as const, count };
  });

export type PublishJob = {
  id: string;
  postId: string;
  provider: string;
  state: string;
  attempts: number;
  detail: string;
  updatedAt: string;
};

export const listPublishJobs = createServerFn({ method: "GET" })
  .validator((input: { orgId?: string }) => ({ orgId: clip(input?.orgId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<PublishJob[]> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "read");
    const rows = await sql<{ id: string; post_id: string; provider: string; state: string; attempts: number; detail: string; updated_at: unknown }>`
      select id, post_id, provider, state, attempts, detail, updated_at
      from publish_jobs
      where org_id = ${access.org.id} and state in ('failed', 'dead', 'ambiguous')
      order by updated_at desc
      limit 40
    `;
    return rows.map((row) => ({
      id: row.id,
      postId: row.post_id,
      provider: row.provider,
      state: row.state,
      attempts: Number(row.attempts),
      detail: row.detail,
      updatedAt: asIso(row.updated_at) ?? "",
    }));
  });

export const recoverPublishJob = createServerFn({ method: "POST" })
  .validator((input: { orgId?: string; jobId?: string; action?: string }) => ({
    orgId: clip(input?.orgId, 80),
    jobId: clip(input?.jobId, 80),
    action: input?.action === "close" ? "close" : "retry",
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "schedule");
    const rows = await sql<{ id: string; post_id: string; state: string }>`
      select id, post_id, state from publish_jobs where id = ${data.jobId} and org_id = ${access.org.id}
    `;
    const job = rows[0];
    if (!job) return { ok: false, error: "That job is not in this workspace." };
    if (data.action === "close") {
      if (job.state !== "ambiguous") return { ok: false, error: "Only an unconfirmed job can be closed without sending." };
      await sql`
        update publish_jobs
        set state = 'closed', detail = 'Closed without sending again. Confirm the network does not already show this post.', updated_at = now()
        where id = ${job.id}
      `;
      await sql`update posts set status = 'failed', updated_at = now() where id = ${job.post_id} and org_id = ${access.org.id} and status = 'ambiguous'`;
      await audit(sql, access.org.id, context.userId, "publish.closed", "post", job.post_id, "Ambiguous job closed without a resend.");
      return { ok: true };
    }
    if (job.state !== "failed" && job.state !== "dead" && job.state !== "ambiguous") {
      return { ok: false, error: "That job does not need a retry." };
    }
    // The next sweep sends under a new key. Retire this job so it neither
    // lingers as queued nor (when it was unconfirmed) blocks the resend. Other
    // networks of the post that were accepted are skipped by the sweep.
    await sql`
      update publish_jobs
      set state = 'retried', lock_token = null, detail = 'Sent again by an owner or manager.', updated_at = now()
      where id = ${job.id}
    `;
    await sql`
      update posts set status = 'scheduled', scheduled_at = now(), updated_at = now()
      where id = ${job.post_id} and org_id = ${access.org.id}
    `;
    await audit(sql, access.org.id, context.userId, "publish.retry", "post", job.post_id, "A person chose to send this job again.");
    return { ok: true };
  });

export const exportWorkspace = createServerFn({ method: "GET" })
  .validator((input: { orgId?: string }) => ({ orgId: clip(input?.orgId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "org");
    const posts = await sql<{ id: string; status: string; master_caption: string; notes: string; tags: string; scheduled_at: unknown; timezone: string }>`
      select id, status, master_caption, notes, tags, scheduled_at, timezone from posts where org_id = ${access.org.id} order by created_at desc limit 500
    `;
    const brands = await sql<{ id: string; name: string; voice: string; audience: string; guidelines: string }>`
      select id, name, voice, audience, guidelines from brands where org_id = ${access.org.id}
    `;
    const members = await sql<{ email: string; role: string; status: string }>`
      select email, role, status from memberships where org_id = ${access.org.id}
    `;
    return {
      org: { id: access.org.id, name: access.org.name, timezone: access.org.timezone, plan: access.org.plan },
      brands: brands.map((row) => ({ id: row.id, name: row.name, voice: row.voice, audience: row.audience, guidelines: row.guidelines })),
      members: members.map((row) => ({ email: row.email, role: row.role, status: row.status })),
      posts: posts.map((row) => ({
        id: row.id,
        status: row.status,
        caption: row.master_caption,
        notes: row.notes,
        tags: row.tags,
        scheduledAt: asIso(row.scheduled_at),
        timezone: row.timezone,
      })),
      note: "Network tokens and passwords are not included.",
    };
  });

export const simulateFailure = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; postId: string }) => ({ orgId: clip(input?.orgId, 80), postId: clip(input?.postId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "schedule");
    const posts = await sql<{ status: string }>`select status from posts where id = ${data.postId} and org_id = ${access.org.id}`;
    if (!posts[0]) return { ok: false, error: "Post not found." };
    const variants = await sql<{ provider: string }>`select provider from post_variants where post_id = ${data.postId} and org_id = ${access.org.id}`;
    const detail = "Simulated failure inside Sociola. No request was sent to the network. No provider id was returned.";
    const list = variants.length ? variants : [{ provider: "none" }];
    for (const variant of list) {
      await sql`
        insert into publish_attempts (id, post_id, org_id, provider, idempotency_key, outcome, detail)
        values (${id()}, ${data.postId}, ${access.org.id}, ${variant.provider}, ${`${data.postId}:${variant.provider}:fail:${id()}`}, 'simulated_failure', ${detail})
      `;
    }
    await sql`update posts set status = 'failed', updated_at = now() where id = ${data.postId} and org_id = ${access.org.id}`;
    await runAutomations(sql, access.org.id, "publish_failed", "A post was marked failed in the sandbox. Nothing was sent.");
    await audit(sql, access.org.id, context.userId, "publish.simulated_failure", "post", data.postId, detail);
    return { ok: true };
  });

export const bulkSchedule = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = rec(input);
    const ids = Array.isArray(row.postIds) ? row.postIds.filter((item): item is string => typeof item === "string").slice(0, 20) : [];
    return { orgId: clip(row.orgId, 80), postIds: ids, start: clip(row.start, 40) };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "schedule");
    let startIso = new Date().toISOString();
    if (data.start) {
      try {
        startIso = zonedLocalToIso(data.start, access.org.timezone);
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : "Enter a start time." };
      }
    }
    const slots = suggestSlots(startIso, access.org.timezone, data.postIds.length);
    let slot = 0;
    let limited = false;
    const skipped: string[] = [];
    for (const postId of data.postIds) {
      const posts = await sql<{ status: string }>`select status from posts where id = ${postId} and org_id = ${access.org.id}`;
      if (!posts[0] || !["draft", "approved", "changes_requested", "failed"].includes(posts[0].status)) {
        skipped.push(postId);
        continue;
      }
      if (access.org.requireApproval && access.role !== "owner" && access.role !== "admin" && posts[0].status !== "approved" && posts[0].status !== "failed") {
        skipped.push(postId);
        continue;
      }
      if (await queueProblem(sql, access.org.id, postId)) {
        skipped.push(postId);
        continue;
      }
      const when = slots[slot];
      if (!when) break;
      const counts = posts[0].status !== "failed"; // a failed post already used its allowance
      if (counts && (await usageAmount(sql, access.org.id, "posts")) >= planById(access.org.plan).postsPerMonth) {
        limited = true;
        break;
      }
      slot += 1;
      await sql`
        update posts set status = 'scheduled', scheduled_at = ${when}, updated_at = now(), updated_by = ${context.userId}
        where id = ${postId} and org_id = ${access.org.id}
      `;
      if (counts) await bump(sql, access.org.id, "posts");
    }
    await audit(sql, access.org.id, context.userId, "post.bulk_scheduled", "post", "", `Queued ${slot}`);
    const warnings: string[] = [];
    if (skipped.length) warnings.push(`${skipped.length} post${skipped.length === 1 ? " was" : "s were"} skipped: not ready to queue, approval needed, or a network check failed.`);
    if (limited) warnings.push(`Queued posts limit reached after ${slot}. The rest were not queued.`);
    if (slot === 0 && warnings.length) return { ok: false, error: warnings.join(" ") };
    return { ok: true, warnings };
  });

const IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

function cleanDataUrl(mime: string, value: string): string | null {
  const prefix = `data:${mime};base64,`;
  if (!value.startsWith(prefix) || value.length > 1_200_000) return null;
  const body = value.slice(prefix.length).replace(/\s/g, "");
  if (!/^[a-z0-9+/=]+$/i.test(body)) return null;
  return prefix + body;
}

export const saveMedia = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = rec(input);
    return {
      orgId: clip(row.orgId, 80),
      name: clip(row.name, 180) || "Untitled",
      mime: clip(row.mime, 80),
      sizeBytes: Math.min(Math.max(num(row.sizeBytes), 0), 20_000_000),
      width: row.width == null ? null : Math.min(Math.max(num(row.width), 0), 20000),
      height: row.height == null ? null : Math.min(Math.max(num(row.height), 0), 20000),
      alt: clip(row.alt, 500),
      folder: clip(row.folder, 80) || "Library",
      tags: clip(row.tags, 200),
      dataUrl: typeof row.dataUrl === "string" ? row.dataUrl : "",
      licenseNote: clip(row.licenseNote, 400),
      expiresOn: clip(row.expiresOn, 10) || null,
    };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "write");
    if (!IMAGE_MIMES.has(data.mime)) {
      return { ok: false, error: "Only JPEG, PNG, WebP, and GIF images are stored. Video bytes need object storage, which is not connected." };
    }
    const dataUrl = cleanDataUrl(data.mime, data.dataUrl);
    if (!dataUrl) return { ok: false, error: "That file could not be stored. Keep images under about 900 KB." };
    const plan = planById(access.org.plan);
    const used = await countOf(sql, "select coalesce(sum(size_bytes), 0) as n from media_assets where org_id = $1 and data_url is not null", access.org.id);
    if (used + data.sizeBytes > plan.mediaBytes) return { ok: false, error: "Media storage limit reached for this plan." };
    const mediaId = id();
    await sql`
      insert into media_assets (
        id, org_id, name, mime, size_bytes, width, height, alt, folder, tags, data_url, license_note, expires_on, created_by
      ) values (
        ${mediaId}, ${access.org.id}, ${data.name}, ${data.mime}, ${data.sizeBytes}, ${data.width}, ${data.height},
        ${data.alt}, ${data.folder}, ${data.tags}, ${dataUrl}, ${data.licenseNote}, ${data.expiresOn}, ${context.userId}
      )
    `;
    await audit(sql, access.org.id, context.userId, "media.added", "media", mediaId, data.name);
    return { ok: true, id: mediaId };
  });

export const listMedia = createServerFn({ method: "POST" })
  .validator((input: { orgId: string }) => ({ orgId: clip(input?.orgId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "read");
    const rows = await sql<Record<string, unknown>>`
      select id, name, mime, size_bytes, width, height, alt, folder, tags, data_url, license_note, expires_on, storage_note, is_sample
      from media_assets where org_id = ${access.org.id} order by created_at desc limit 60
    `;
    return rows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      mime: String(row.mime),
      sizeBytes: num(row.size_bytes),
      width: row.width == null ? null : num(row.width),
      height: row.height == null ? null : num(row.height),
      alt: String(row.alt ?? ""),
      folder: String(row.folder ?? ""),
      tags: String(row.tags ?? ""),
      dataUrl: row.data_url ? String(row.data_url) : null,
      licenseNote: String(row.license_note ?? ""),
      expiresOn: asDay(row.expires_on),
      storageNote: String(row.storage_note ?? ""),
      isSample: flag(row.is_sample),
    }));
  });

export const deleteMedia = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; mediaId: string }) => ({ orgId: clip(input?.orgId, 80), mediaId: clip(input?.mediaId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "write");
    const rows = await sql`delete from media_assets where id = ${data.mediaId} and org_id = ${access.org.id} returning id`;
    if (!rows[0]) return { ok: false, error: "File not found." };
    await audit(sql, access.org.id, context.userId, "media.deleted", "media", data.mediaId, "File removed");
    return { ok: true };
  });

export const saveBrand = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = rec(input);
    return {
      orgId: clip(row.orgId, 80),
      id: clip(row.id, 80) || null,
      name: clip(row.name, 80),
      industry: clip(row.industry, 80),
      audience: clip(row.audience, 400),
      voice: clip(row.voice, 800),
      guidelines: clip(row.guidelines, 2000),
    };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "write");
    if (!data.name) return { ok: false, error: "Name the brand." };
    if (!data.id) {
      const plan = planById(access.org.plan);
      const count = await countOf(sql, "select count(*) as n from brands where org_id = $1 and is_sample = false", access.org.id);
      if (count >= plan.brands) return { ok: false, error: `Brand limit reached (${plan.brands}).` };
      const brandId = id();
      await sql`
        insert into brands (id, org_id, name, industry, audience, voice, guidelines)
        values (${brandId}, ${access.org.id}, ${data.name}, ${data.industry}, ${data.audience}, ${data.voice}, ${data.guidelines})
      `;
      return { ok: true, id: brandId };
    }
    const rows = await sql`
      update brands set name = ${data.name}, industry = ${data.industry}, audience = ${data.audience},
        voice = ${data.voice}, guidelines = ${data.guidelines}
      where id = ${data.id} and org_id = ${access.org.id} returning id
    `;
    if (!rows[0]) return { ok: false, error: "Brand not found." };
    return { ok: true, id: data.id };
  });

export const deleteBrand = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; brandId: string }) => ({ orgId: clip(input?.orgId, 80), brandId: clip(input?.brandId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "org");
    const rows = await sql`delete from brands where id = ${data.brandId} and org_id = ${access.org.id} returning id`;
    if (!rows[0]) return { ok: false, error: "Brand not found." };
    return { ok: true };
  });

export const connectAccount = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = rec(input);
    return {
      orgId: clip(row.orgId, 80),
      brandId: clip(row.brandId, 80) || null,
      provider: clip(row.provider, 40),
      handle: clip(row.handle, 80).replace(/^@/, "").toLowerCase(),
      displayName: clip(row.displayName, 80),
    };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "accounts");
    if (!providerById(data.provider)) return { ok: false, error: "Unknown network." };
    if (!data.handle) return { ok: false, error: "Enter a handle." };
    await ownedBrand(sql, access.org.id, data.brandId);
    const existing = await sql<{ id: string }>`
      select id from social_accounts where org_id = ${access.org.id} and provider = ${data.provider} and handle = ${data.handle}
    `;
    if (existing[0]) {
      await sql`
        update social_accounts set status = 'sandbox', display_name = ${data.displayName || data.handle}, brand_id = ${data.brandId}
        where id = ${existing[0].id} and org_id = ${access.org.id}
      `;
      await audit(sql, access.org.id, context.userId, "account.sandbox", "account", existing[0].id, "Sandbox connection restored. No OAuth token stored.");
      return { ok: true, id: existing[0].id };
    }
    const plan = planById(access.org.plan);
    const count = await countOf(sql, "select count(*) as n from social_accounts where org_id = $1 and status in ('sandbox', 'connected') and is_sample = false", access.org.id);
    if (count >= plan.accounts) return { ok: false, error: `Connected account limit reached (${plan.accounts}).` };
    const accountId = id();
    await sql`
      insert into social_accounts (id, org_id, brand_id, provider, handle, display_name, status)
      values (${accountId}, ${access.org.id}, ${data.brandId}, ${data.provider}, ${data.handle}, ${data.displayName || data.handle}, 'sandbox')
    `;
    await audit(sql, access.org.id, context.userId, "account.sandbox", "account", accountId, "Sandbox account added. No OAuth token stored.");
    return { ok: true, id: accountId };
  });

export const disconnectAccount = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; accountId: string }) => ({ orgId: clip(input?.orgId, 80), accountId: clip(input?.accountId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "accounts");
    const rows = await sql`
      update social_accounts set status = 'disconnected', access_token = null, refresh_token = null
      where id = ${data.accountId} and org_id = ${access.org.id} returning id
    `;
    if (!rows[0]) return { ok: false, error: "Account not found." };
    await audit(sql, access.org.id, context.userId, "account.disconnected", "account", data.accountId, "Disconnected. Any saved token for this account was removed.");
    return { ok: true };
  });

export const saveCampaign = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = rec(input);
    return {
      orgId: clip(row.orgId, 80),
      id: clip(row.id, 80) || null,
      brandId: clip(row.brandId, 80) || null,
      name: clip(row.name, 120),
      objective: clip(row.objective, 400),
      audience: clip(row.audience, 400),
      startsOn: clip(row.startsOn, 10) || null,
      endsOn: clip(row.endsOn, 10) || null,
      budgetCents: Math.min(Math.max(num(row.budgetCents), 0), 1_000_000_000),
      kpiName: clip(row.kpiName, 80),
      kpiTarget: clip(row.kpiTarget, 80),
      kpiActual: clip(row.kpiActual, 80),
      notes: clip(row.notes, 2000),
      status: ["planned", "active", "ended"].includes(String(row.status)) ? String(row.status) : "planned",
    };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "write");
    if (!data.name) return { ok: false, error: "Name the campaign." };
    await ownedBrand(sql, access.org.id, data.brandId);
    if (data.id) {
      const rows = await sql`
        update campaigns set brand_id = ${data.brandId}, name = ${data.name}, objective = ${data.objective}, audience = ${data.audience},
          starts_on = ${data.startsOn}, ends_on = ${data.endsOn}, budget_cents = ${data.budgetCents}, kpi_name = ${data.kpiName},
          kpi_target = ${data.kpiTarget}, kpi_actual = ${data.kpiActual}, notes = ${data.notes}, status = ${data.status}
        where id = ${data.id} and org_id = ${access.org.id} returning id
      `;
      if (!rows[0]) return { ok: false, error: "Campaign not found." };
      return { ok: true, id: data.id };
    }
    const campaignId = id();
    await sql`
      insert into campaigns (id, org_id, brand_id, name, objective, audience, starts_on, ends_on, budget_cents, kpi_name, kpi_target, kpi_actual, notes, status)
      values (
        ${campaignId}, ${access.org.id}, ${data.brandId}, ${data.name}, ${data.objective}, ${data.audience},
        ${data.startsOn}, ${data.endsOn}, ${data.budgetCents}, ${data.kpiName}, ${data.kpiTarget}, ${data.kpiActual}, ${data.notes}, ${data.status}
      )
    `;
    return { ok: true, id: campaignId };
  });

export const deleteCampaign = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; campaignId: string }) => ({ orgId: clip(input?.orgId, 80), campaignId: clip(input?.campaignId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "write");
    const rows = await sql`delete from campaigns where id = ${data.campaignId} and org_id = ${access.org.id} returning id`;
    if (!rows[0]) return { ok: false, error: "Campaign not found." };
    return { ok: true };
  });

const TRIGGERS = new Set(["approval_requested", "approval_decided", "publish_failed", "sandbox_recorded"]);

export const saveAutomation = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = rec(input);
    return { orgId: clip(row.orgId, 80), name: clip(row.name, 80), trigger: clip(row.trigger, 40) };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "automations");
    if (!data.name) return { ok: false, error: "Name the automation." };
    if (!TRIGGERS.has(data.trigger)) return { ok: false, error: "Choose a supported trigger." };
    const autoId = id();
    await sql`
      insert into automations (id, org_id, name, trigger, enabled) values (${autoId}, ${access.org.id}, ${data.name}, ${data.trigger}, true)
    `;
    await audit(sql, access.org.id, context.userId, "automation.created", "automation", autoId, data.trigger);
    return { ok: true, id: autoId };
  });

export const toggleAutomation = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; automationId: string; enabled: boolean }) => ({
    orgId: clip(input?.orgId, 80),
    automationId: clip(input?.automationId, 80),
    enabled: Boolean(input?.enabled),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "automations");
    const rows = await sql`
      update automations set enabled = ${data.enabled} where id = ${data.automationId} and org_id = ${access.org.id} returning id
    `;
    if (!rows[0]) return { ok: false, error: "Automation not found." };
    return { ok: true };
  });

export const deleteAutomation = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; automationId: string }) => ({
    orgId: clip(input?.orgId, 80),
    automationId: clip(input?.automationId, 80),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "automations");
    await sql`delete from automations where id = ${data.automationId} and org_id = ${access.org.id}`;
    return { ok: true };
  });

export const saveTemplate = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = rec(input);
    return { orgId: clip(row.orgId, 80), name: clip(row.name, 80), body: clip(row.body, 4000), providers: clip(row.providers, 200) };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "write");
    if (!data.name || !data.body) return { ok: false, error: "A template needs a name and body." };
    const templateId = id();
    await sql`
      insert into content_templates (id, org_id, name, body, providers)
      values (${templateId}, ${access.org.id}, ${data.name}, ${data.body}, ${data.providers})
    `;
    return { ok: true, id: templateId };
  });

export const deleteTemplate = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; templateId: string }) => ({ orgId: clip(input?.orgId, 80), templateId: clip(input?.templateId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "write");
    await sql`delete from content_templates where id = ${data.templateId} and org_id = ${access.org.id}`;
    return { ok: true };
  });

export const saveThread = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = rec(input);
    return {
      orgId: clip(row.orgId, 80),
      provider: clip(row.provider, 40),
      author: clip(row.author, 80),
      subject: clip(row.subject, 160),
      body: clip(row.body, 4000),
      labels: clip(row.labels, 160),
    };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "write");
    if (!providerById(data.provider)) return { ok: false, error: "Choose a network." };
    if (!data.author || !data.body) return { ok: false, error: "Add an author and a message." };
    const threadId = id();
    await sql`
      insert into inbox_threads (id, org_id, provider, author, subject, status, labels)
      values (${threadId}, ${access.org.id}, ${data.provider}, ${data.author}, ${data.subject}, 'open', ${data.labels})
    `;
    await sql`
      insert into inbox_messages (id, thread_id, org_id, body, direction, author)
      values (${id()}, ${threadId}, ${access.org.id}, ${data.body}, 'inbound', ${data.author})
    `;
    return { ok: true, id: threadId };
  });

export const updateThread = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = rec(input);
    const status = row.status === "open" || row.status === "pending" || row.status === "resolved" ? row.status : "open";
    return {
      orgId: clip(row.orgId, 80),
      threadId: clip(row.threadId, 80),
      status,
      assigneeUserId: clip(row.assigneeUserId, 80) || null,
      labels: clip(row.labels, 160),
    };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "write");
    if (data.assigneeUserId) {
      const members = await sql`select id from memberships where org_id = ${access.org.id} and user_id = ${data.assigneeUserId} and status = 'active'`;
      if (!members[0]) return { ok: false, error: "Assignee is not in this workspace." };
    }
    const rows = await sql`
      update inbox_threads set status = ${data.status}, assignee_user_id = ${data.assigneeUserId}, labels = ${data.labels}, updated_at = now()
      where id = ${data.threadId} and org_id = ${access.org.id} returning id
    `;
    if (!rows[0]) return { ok: false, error: "Conversation not found." };
    return { ok: true };
  });

export const addThreadMessage = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = rec(input);
    const direction = row.direction === "internal" || row.direction === "outbound_unsent" ? row.direction : "internal";
    return { orgId: clip(row.orgId, 80), threadId: clip(row.threadId, 80), body: clip(row.body, 4000), direction };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "write");
    if (!data.body) return { ok: false, error: "Write a message." };
    const threads = await sql`select id from inbox_threads where id = ${data.threadId} and org_id = ${access.org.id}`;
    if (!threads[0]) return { ok: false, error: "Conversation not found." };
    const user = await caller(sql, context.userId);
    await sql`
      insert into inbox_messages (id, thread_id, org_id, body, direction, author)
      values (${id()}, ${data.threadId}, ${access.org.id}, ${data.body}, ${data.direction}, ${user.name || user.email || "Member"})
    `;
    await sql`update inbox_threads set updated_at = now() where id = ${data.threadId} and org_id = ${access.org.id}`;
    return { ok: true };
  });

export const getThread = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; threadId: string }) => ({ orgId: clip(input?.orgId, 80), threadId: clip(input?.threadId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "read");
    const rows = await sql<Record<string, unknown>>`
      select body, direction, author, created_at from inbox_messages
      where thread_id = ${data.threadId} and org_id = ${access.org.id} order by created_at
    `;
    return rows.map((row) => ({
      body: String(row.body),
      direction: String(row.direction),
      author: String(row.author),
      createdAt: asIso(row.created_at) ?? "",
    }));
  });

export const saveReply = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; title: string; body: string }) => ({
    orgId: clip(input?.orgId, 80),
    title: clip(input?.title, 80),
    body: clip(input?.body, 2000),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "write");
    if (!data.title || !data.body) return { ok: false, error: "A saved reply needs a title and body." };
    const replyId = id();
    await sql`insert into saved_replies (id, org_id, title, body) values (${replyId}, ${access.org.id}, ${data.title}, ${data.body})`;
    return { ok: true, id: replyId };
  });

export const deleteReply = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; replyId: string }) => ({ orgId: clip(input?.orgId, 80), replyId: clip(input?.replyId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "write");
    await sql`delete from saved_replies where id = ${data.replyId} and org_id = ${access.org.id}`;
    return { ok: true };
  });

export const inviteMember = createServerFn({ method: "POST" })
  .validator((input: { orgId?: string; email?: string; role?: string }) => ({
    orgId: clip(input?.orgId, 80),
    email: clip(input?.email, 180).toLowerCase(),
    role: clip(input?.role, 20),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "members");
    if (!data.email.includes("@")) return { ok: false, error: "Enter an email address." };
    if (!isRole(data.role) || data.role === "owner") return { ok: false, error: "Choose a role other than owner." };
    const plan = planById(access.org.plan);
    const count = await countOf(sql, "select count(*) as n from memberships where org_id = $1", access.org.id);
    if (count >= plan.members) return { ok: false, error: `Member limit reached (${plan.members}).` };
    const existing = await sql`
      select id from memberships where org_id = ${access.org.id} and lower(email) = ${data.email}
    `;
    if (existing[0]) return { ok: false, error: "That email is already on the workspace." };
    // The invite waits until someone proves this address with an emailed code
    // (see `ensureWorkspace`). No account or password is made for them here:
    // an account created by the inviter would let the inviter sign in as them.
    const memberId = id();
    await sql`
      insert into memberships (id, org_id, user_id, email, role, status)
      values (${memberId}, ${access.org.id}, null, ${data.email}, ${data.role}, 'invited')
    `;
    let warning = "";
    try {
      const { appOrigin } = await import("@/lib/sociola/networks.server");
      const { getRequest } = await import("@tanstack/react-start/server");
      const { sendInviteMail } = await import("@/lib/auth/mail.server");
      const inviter = await caller(sql, context.userId);
      const sent = await sendInviteMail({
        to: data.email,
        workspace: access.org.name,
        role: data.role,
        inviter: inviter.name || inviter.email || "A teammate",
        signUpUrl: `${appOrigin(getRequest())}/signup`,
        signInUrl: `${appOrigin(getRequest())}/login`,
      });
      if (!sent.sent) warning = `The invite is saved, but the email was not sent: ${sent.error}`;
    } catch (error) {
      warning = `The invite is saved, but the email was not sent: ${error instanceof Error ? error.message : "unknown error"}`;
    }
    await audit(sql, access.org.id, context.userId, "member.invited", "membership", memberId, `${data.email} invited as ${data.role}.`);
    return warning ? { ok: true, id: memberId, warnings: [warning] } : { ok: true, id: memberId };
  });

export const passwordStatus = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const rows = await sql<{ must_change_password: unknown }>`
      select must_change_password from login_requirements where user_id = ${context.userId}
    `;
    return { mustChange: flag(rows[0]?.must_change_password) };
  });

export const replaceAssignedPassword = createServerFn({ method: "POST" })
  .validator((input: { current?: string; next?: string }) => ({
    current: typeof input?.current === "string" ? input.current.slice(0, 200) : "",
    next: typeof input?.next === "string" ? input.next.slice(0, 200) : "",
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const required = await sql<{ must_change_password: unknown }>`
      select must_change_password from login_requirements where user_id = ${context.userId}
    `;
    if (!flag(required[0]?.must_change_password)) return { ok: false, error: "A new password is not required." };
    const weak = passwordProblem(data.next);
    if (weak) return { ok: false, error: weak };
    if (data.next === data.current) return { ok: false, error: "Choose a password that is different from the temporary one." };
    const accounts = await sql<{ id: string; password: string | null }>`
      select id, password from "account" where "userId" = ${context.userId} and "providerId" = 'credential'
    `;
    const account = accounts[0];
    if (!account?.password) return { ok: false, error: "This login has no password to replace." };
    const { hashPassword, verifyPassword } = await import("better-auth/crypto");
    if (!(await verifyPassword({ hash: account.password, password: data.current }))) return { ok: false, error: "The temporary password is not right." };
    const hashed = await hashPassword(data.next);
    await sql`update "account" set password = ${hashed}, "updatedAt" = ${new Date().toISOString()} where id = ${account.id}`;
    await sql`update login_requirements set must_change_password = false where user_id = ${context.userId}`;
    const people = await sql<{ email: string }>`select email from "user" where id = ${context.userId}`;
    if (people[0]?.email) {
      try {
        const { sendPasswordChangedMail } = await import("@/lib/auth/mail.server");
        await sendPasswordChangedMail({ to: people[0].email });
      } catch {
        /* The password is already saved. A mail failure must not undo it. */
      }
    }
    return { ok: true };
  });

export const setMemberRole = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; memberId: string; role: string }) => ({
    orgId: clip(input?.orgId, 80),
    memberId: clip(input?.memberId, 80),
    role: clip(input?.role, 20),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "members");
    if (!isRole(data.role) || data.role === "owner") return { ok: false, error: "Choose a role other than owner." };
    const rows = await sql<{ role: string }>`select role from memberships where id = ${data.memberId} and org_id = ${access.org.id}`;
    if (!rows[0]) return { ok: false, error: "Member not found." };
    if (rows[0].role === "owner") {
      const owners = await sql`select id from memberships where org_id = ${access.org.id} and role = 'owner' and status = 'active'`;
      if (owners.length < 2) return { ok: false, error: "The last owner cannot be changed." };
    }
    await sql`update memberships set role = ${data.role} where id = ${data.memberId} and org_id = ${access.org.id}`;
    await audit(sql, access.org.id, context.userId, "member.role", "membership", data.memberId, data.role);
    return { ok: true };
  });

export const saveRoleAccess = createServerFn({ method: "POST" })
  .validator((input: { orgId?: string; role?: string; permission?: string; allowed?: boolean }) => ({
    orgId: clip(input?.orgId, 80),
    role: clip(input?.role, 20),
    permission: clip(input?.permission, 20),
    allowed: Boolean(input?.allowed),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "members");
    if (access.role !== "owner" && access.role !== "admin") fail("Only an owner or admin can change role access.");
    if (!isAssignableRole(data.role) || !isAssignableAccess(data.permission)) return { ok: false, error: "That access cannot be changed." };
    await sql`
      insert into role_access (org_id, role, permission, allowed)
      values (${access.org.id}, ${data.role}, ${data.permission}, ${data.allowed})
      on conflict (org_id, role, permission) do update set allowed = ${data.allowed}
    `;
    await audit(sql, access.org.id, context.userId, "role.access", "organization", access.org.id, `${data.role} ${data.permission} ${data.allowed ? "on" : "off"}`);
    return { ok: true };
  });

export const removeMember = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; memberId: string }) => ({ orgId: clip(input?.orgId, 80), memberId: clip(input?.memberId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "members");
    const rows = await sql<{ role: string }>`select role from memberships where id = ${data.memberId} and org_id = ${access.org.id}`;
    if (!rows[0]) return { ok: false, error: "Member not found." };
    if (rows[0].role === "owner") {
      const owners = await sql`select id from memberships where org_id = ${access.org.id} and role = 'owner' and status = 'active'`;
      if (owners.length < 2) return { ok: false, error: "The last owner cannot be removed." };
    }
    await sql`delete from memberships where id = ${data.memberId} and org_id = ${access.org.id}`;
    await audit(sql, access.org.id, context.userId, "member.removed", "membership", data.memberId, "Removed");
    return { ok: true };
  });

export const updateOrg = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = rec(input);
    return {
      orgId: clip(row.orgId, 80),
      name: clip(row.name, 80),
      timezone: clip(row.timezone, 80),
      requireApproval: Boolean(row.requireApproval),
    };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "org");
    if (!data.name) return { ok: false, error: "Name the workspace." };
    if (!TIMEZONES.includes(data.timezone)) return { ok: false, error: "Choose a supported time zone." };
    await sql`
      update organizations set name = ${data.name}, timezone = ${data.timezone}, require_approval = ${data.requireApproval}
      where id = ${access.org.id}
    `;
    await audit(sql, access.org.id, context.userId, "org.updated", "organization", access.org.id, data.timezone);
    return { ok: true };
  });

export const saveChatHook = createServerFn({ method: "POST" })
  .validator((input: { orgId?: string; provider?: string; url?: string }) => ({
    orgId: clip(input?.orgId, 80),
    provider: input?.provider === "teams" ? "teams" : "slack",
    url: clip(input?.url, 2000),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "org");
    if (!data.url) {
      await sql`delete from chat_hooks where org_id = ${access.org.id} and provider = ${data.provider}`;
      await audit(sql, access.org.id, context.userId, "chat.removed", "organization", access.org.id, data.provider);
      return { ok: true };
    }
    const url = chatWebhook(data.provider, data.url);
    if (!url) return { ok: false, error: data.provider === "slack" ? "Paste a Slack incoming webhook from hooks.slack.com." : "Paste a Microsoft Teams incoming webhook." };
    await sql`
      insert into chat_hooks (org_id, provider, webhook_url, updated_by)
      values (${access.org.id}, ${data.provider}, ${url}, ${context.userId})
      on conflict (org_id, provider) do update set webhook_url = ${url}, updated_by = ${context.userId}, updated_at = now()
    `;
    await audit(sql, access.org.id, context.userId, "chat.saved", "organization", access.org.id, data.provider);
    return { ok: true };
  });

export const testChatHook = createServerFn({ method: "POST" })
  .validator((input: { orgId?: string; provider?: string }) => ({
    orgId: clip(input?.orgId, 80),
    provider: input?.provider === "teams" ? "teams" : "slack",
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "org");
    const rows = await sql<{ provider: string }>`select provider from chat_hooks where org_id = ${access.org.id} and provider = ${data.provider}`;
    if (!rows[0]) return { ok: false, error: "Save a webhook first." };
    await notifyChats(sql, access.org.id, "Test from Sociola", "This workspace can send notices here. Social posts are not published from this message.", data.provider === "teams" ? "teams" : "slack");
    return { ok: true };
  });

export const setSuspended = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; suspended: boolean }) => ({ orgId: clip(input?.orgId, 80), suspended: Boolean(input?.suspended) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, data.suspended ? "read" : "unsuspend");
    if (access.role !== "owner") fail("Only an owner can pause or resume the workspace.");
    await sql`update organizations set suspended = ${data.suspended} where id = ${access.org.id}`;
    await audit(sql, access.org.id, context.userId, data.suspended ? "org.paused" : "org.resumed", "organization", access.org.id, "");
    return { ok: true };
  });

export const setPlan = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; plan: string }) => ({ orgId: clip(input?.orgId, 80), plan: clip(input?.plan, 20) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "billing");
    if (access.role !== "owner") fail("Only an owner can change the plan.");
    if (data.plan !== "trial" && data.plan !== "studio" && data.plan !== "agency") return { ok: false, error: "Unknown plan." };
    await sql`update organizations set plan = ${data.plan} where id = ${access.org.id}`;
    await audit(sql, access.org.id, context.userId, "plan.changed", "organization", access.org.id, `${data.plan}. No card was charged. Billing provider is not connected.`);
    return { ok: true };
  });

export const deleteOrg = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; confirm: string }) => ({ orgId: clip(input?.orgId, 80), confirm: clip(input?.confirm, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "read");
    if (access.role !== "owner") fail("Only an owner can delete the workspace.");
    if (data.confirm !== access.org.name) return { ok: false, error: "Type the workspace name to delete it." };
    await sql`delete from organizations where id = ${access.org.id}`;
    return { ok: true, reset: true };
  });

export type LoginRow = { id: string; name: string; email: string; workspaces: number; self: boolean };

export const listLogins = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<LoginRow[]> => {
    const sql = await getSql();
    if (!platformCan(await platformRoleOf(sql, context.userId), "users.read")) fail("Your platform role cannot see every login.");
    const rows = await sql<{ id: string; name: string; email: string; workspaces: number }>`
      select u.id, u.name, u.email, count(m.id)::int as workspaces
      from "user" u
      left join memberships m on m.user_id = u.id and m.status = 'active'
      group by u.id, u.name, u.email
      order by u.email
    `;
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      workspaces: Number(row.workspaces),
      self: row.id === context.userId,
    }));
  });

export const deleteLogin = createServerFn({ method: "POST" })
  .validator((input: { userId?: string; reason?: string; confirmEmail?: string }) => ({
    userId: clip(input?.userId, 80),
    reason: clip(input?.reason, 300),
    confirmEmail: clip(input?.confirmEmail, 120).toLowerCase(),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    platformRate(context.userId);
    if (!platformCan(await platformRoleOf(sql, context.userId), "users.delete")) fail("Your platform role cannot delete a login.");
    if (!data.userId) return { ok: false, error: "Choose a login." };
    if (data.reason.trim().length < 8) return { ok: false, error: "Enter a reason of at least 8 characters." };
    if (data.userId === context.userId) return { ok: false, error: "You cannot delete the login you are using." };
    const rows = await sql<{ id: string; email: string }>`select id, email from "user" where id = ${data.userId}`;
    if (!rows[0]) return { ok: false, error: "That login does not exist." };
    if (data.confirmEmail !== rows[0].email.toLowerCase()) return { ok: false, error: "Type the email address to confirm." };
    await sql`delete from memberships where user_id = ${data.userId}`;
    await sql`delete from platform_admins where user_id = ${data.userId}`;
    await sql`delete from support_sessions where actor_id = ${data.userId}`;
    await sql`delete from "session" where "userId" = ${data.userId}`;
    await sql`delete from "account" where "userId" = ${data.userId}`;
    await sql`delete from "user" where id = ${data.userId}`;
    await platformAudit(sql, context.userId, "user.deleted", rows[0].email, data.reason, "deleted");
    return { ok: true };
  });

export const setLoginSuspended = createServerFn({ method: "POST" })
  .validator((input: { userId?: string; suspended?: boolean; reason?: string }) => ({
    userId: clip(input?.userId, 80),
    suspended: Boolean(input?.suspended),
    reason: clip(input?.reason, 300),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    platformRate(context.userId);
    const actorRole = await platformRoleOf(sql, context.userId);
    if (!data.userId) return { ok: false, error: "Choose a login." };
    if (data.reason.trim().length < 8) return { ok: false, error: "Enter a reason of at least 8 characters." };
    if (!platformCan(actorRole, "users.write")) return { ok: false, error: "Your platform role cannot suspend a login." };
    const rows = await sql<{ id: string; email: string }>`select id, email from "user" where id = ${data.userId}`;
    if (!rows[0]) return { ok: false, error: "That login does not exist." };
    if (data.suspended) {
      const supers = await sql<{ n: number }>`select count(*)::int as n from platform_admins where role = 'super' or role is null`;
      const target = await sql<{ role: string | null }>`select role from platform_admins where user_id = ${data.userId}`;
      const targetIsLastSuper = Boolean(target[0]) && (target[0].role === "super" || target[0].role == null) && Number(supers[0]?.n ?? 0) <= 1;
      const decision = suspendDecision({
        actorRole,
        actorId: context.userId,
        targetId: data.userId,
        reason: data.reason,
        targetIsLastSuper,
      }) as { ok: boolean; error?: string };
      if (!decision.ok) return { ok: false, error: decision.error || "Not allowed." };
    }
    await sql`
      insert into login_status (user_id, suspended, reason, updated_by)
      values (${data.userId}, ${data.suspended}, ${data.reason}, ${context.userId})
      on conflict (user_id) do update set suspended = ${data.suspended}, reason = ${data.reason}, updated_by = ${context.userId}, updated_at = now()
    `;
    if (data.suspended) await sql`delete from "session" where "userId" = ${data.userId}`;
    await platformAudit(sql, context.userId, data.suspended ? "user.suspended" : "user.reactivated", rows[0].email, data.reason, data.suspended ? "suspended" : "active");
    return { ok: true };
  });

export const createLogin = createServerFn({ method: "POST" })
  .validator((input: { name?: string; email?: string; password?: string; orgId?: string; role?: string }) => ({
    name: clip(input?.name, 80),
    email: clip(input?.email, 120).toLowerCase(),
    password: typeof input?.password === "string" ? input.password.slice(0, 200) : "",
    orgId: clip(input?.orgId, 80),
    role: clip(input?.role, 20) || "editor",
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    if (!platformCan(await platformRoleOf(sql, context.userId), "users.write")) fail("Your platform role cannot add a login.");
    if (!data.name) return { ok: false, error: "Enter a name." };
    if (!data.email.includes("@")) return { ok: false, error: "Enter an email." };
    const weak = passwordProblem(data.password);
    if (weak) return { ok: false, error: weak };
    if (!isRole(data.role)) return { ok: false, error: "Unknown role." };
    const taken = await sql<{ id: string }>`select id from "user" where lower(email) = ${data.email}`;
    if (taken[0]) return { ok: false, error: "That email already has a login." };
    const userId = await ensureLogin(sql, data.email, data.name, data.password);
    if (data.orgId) {
      const orgs = await sql<{ id: string }>`select id from organizations where id = ${data.orgId}`;
      if (!orgs[0]) return { ok: false, error: "That workspace does not exist." };
      const member = await sql<{ id: string }>`
        select id from memberships where org_id = ${data.orgId} and user_id = ${userId}
      `;
      if (!member[0]) {
        await sql`
          insert into memberships (id, org_id, user_id, email, role, status)
          values (${id()}, ${data.orgId}, ${userId}, ${data.email}, ${data.role}, 'active')
        `;
      }
    }
    return { ok: true, id: userId };
  });

export type NetworkAccountRow = {
  id: string;
  orgId: string;
  orgName: string;
  provider: string;
  handle: string;
  status: string;
};

export const listNetworkAccounts = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<NetworkAccountRow[]> => {
    const sql = await getSql();
    if (!platformCan(await platformRoleOf(sql, context.userId), "integrations.read")) fail("Your platform role cannot see every social account.");
    const rows = await sql<{ id: string; org_id: string; org_name: string; provider: string; handle: string; status: string }>`
      select s.id, s.org_id, o.name as org_name, s.provider, s.handle, s.status
      from social_accounts s
      join organizations o on o.id = s.org_id
      where s.status <> 'disconnected'
      order by o.name, s.provider, s.handle
    `;
    return rows.map((row) => ({
      id: row.id,
      orgId: row.org_id,
      orgName: row.org_name,
      provider: row.provider,
      handle: row.handle,
      status: row.status,
    }));
  });

export const deleteNetworkAccount = createServerFn({ method: "POST" })
  .validator((input: { accountId?: string }) => ({ accountId: clip(input?.accountId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    if (!platformCan(await platformRoleOf(sql, context.userId), "integrations.write")) fail("Your platform role cannot delete a social account.");
    const rows = await sql<{ id: string; org_id: string }>`
      delete from social_accounts where id = ${data.accountId} returning id, org_id
    `;
    if (!rows[0]) return { ok: false, error: "That social account does not exist." };
    await audit(sql, rows[0].org_id, context.userId, "account.deleted", "account", rows[0].id, "Removed from the platform console. Any saved token was deleted with it.");
    await platformAudit(sql, context.userId, "integration.deleted", rows[0].id, "Social account removed", "deleted");
    return { ok: true };
  });

const FLAG_KEYS = ["publishing", "automations", "ai", "integrations"] as const;

export type PlatformHome = {
  role: string;
  permissions: string[];
  mfa: "not_connected";
  revenue: null;
  notes: string[];
  metrics: {
    users: number;
    organizations: number;
    mediaBytes: number;
    aiRuns: number;
    connected: number;
    sandbox: number;
    jobs: { state: string; count: number }[];
    plans: { plan: string; count: number }[];
  };
  flags: { key: string; enabled: boolean }[];
  users: { id: string; name: string; email: string; platformRole: string | null; workspaces: number; suspended: boolean }[];
  organizations: { id: string; name: string; plan: string; suspended: boolean; members: number }[];
  jobs: { id: string; orgName: string; provider: string; state: string; detail: string }[];
  audit: { id: string; actor: string; action: string; target: string; reason: string; result: string; createdAt: string }[];
};

export const platformHome = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<PlatformHome> => {
    const sql = await getSql();
    const role = await platformRoleOf(sql, context.userId);
    if (!role || !platformCan(role, "audit.read") && !platformCan(role, "users.read") && !platformCan(role, "orgs.read")) {
      fail("You do not have a platform role.");
    }
    if (!role) fail("You do not have a platform role.");
    const users = await sql<{ n: number }>`select count(*)::int as n from "user"`;
    const orgs = await sql<{ n: number }>`select count(*)::int as n from organizations`;
    const media = await sql<{ n: number }>`select coalesce(sum(size_bytes), 0)::int as n from media_assets where data_url is not null`;
    const ai = await sql<{ n: number }>`select count(*)::int as n from ai_runs`;
    const connected = await sql<{ n: number }>`select count(*)::int as n from social_accounts where status = 'connected'`;
    const sandbox = await sql<{ n: number }>`select count(*)::int as n from social_accounts where status = 'sandbox'`;
    const jobs = await sql<{ state: string; n: number }>`select state, count(*)::int as n from publish_jobs group by state`;
    const plans = await sql<{ plan: string; n: number }>`select plan, count(*)::int as n from organizations group by plan`;
    const flags = await sql<{ key: string; enabled: unknown }>`select key, enabled from feature_flags`;
    const flagMap = new Map(flags.map((row) => [row.key, flag(row.enabled)]));
    const people = await sql<{ id: string; name: string; email: string; platform_role: string | null; workspaces: number; suspended: unknown }>`
      select u.id, u.name, u.email, p.role as platform_role, count(m.id)::int as workspaces, s.suspended
      from "user" u
      left join platform_admins p on p.user_id = u.id
      left join memberships m on m.user_id = u.id and m.status = 'active'
      left join login_status s on s.user_id = u.id
      group by u.id, u.name, u.email, p.role, s.suspended
      order by u.email
      limit 80
    `;
    const companies = await sql<{ id: string; name: string; plan: string; suspended: unknown; members: number }>`
      select o.id, o.name, o.plan, o.suspended, count(m.id)::int as members
      from organizations o
      left join memberships m on m.org_id = o.id and m.status = 'active'
      group by o.id
      order by o.name
      limit 80
    `;
    const recentJobs = await sql<{ id: string; org_name: string; provider: string; state: string; detail: string }>`
      select j.id, o.name as org_name, j.provider, j.state, j.detail
      from publish_jobs j join organizations o on o.id = j.org_id
      order by j.updated_at desc limit 20
    `;
    const auditRows = await sql<{ id: string; actor: string; action: string; target: string; reason: string; result: string; created_at: unknown }>`
      select a.id, coalesce(u.email, a.actor_id) as actor, a.action, a.target, a.reason, a.result, a.created_at
      from platform_audit a left join "user" u on u.id = a.actor_id
      order by a.created_at desc limit 40
    `;
    return {
      role,
      permissions: permissionsFor(role),
      mfa: "not_connected",
      revenue: null,
      notes: [
        "Revenue is unavailable. No payment provider is connected.",
        "MFA and passkeys are not connected. This session is the normal sign-in cookie.",
        "Audit rows are stored in the app database. There is no separate tamper-proof log store, and this screen cannot delete them.",
        "Counts are live database counts, not a cached analytics product.",
      ],
      metrics: {
        users: Number(users[0]?.n ?? 0),
        organizations: Number(orgs[0]?.n ?? 0),
        mediaBytes: Number(media[0]?.n ?? 0),
        aiRuns: Number(ai[0]?.n ?? 0),
        connected: Number(connected[0]?.n ?? 0),
        sandbox: Number(sandbox[0]?.n ?? 0),
        jobs: jobs.map((row) => ({ state: row.state, count: Number(row.n) })),
        plans: plans.map((row) => ({ plan: row.plan, count: Number(row.n) })),
      },
      flags: FLAG_KEYS.map((key) => ({ key, enabled: flagMap.get(key) ?? true })),
      users: people.map((row) => ({
        id: row.id,
        name: row.name,
        email: row.email,
        platformRole: row.platform_role,
        workspaces: Number(row.workspaces),
        suspended: flag(row.suspended),
      })),
      organizations: companies.map((row) => ({
        id: row.id,
        name: row.name,
        plan: row.plan,
        suspended: flag(row.suspended),
        members: Number(row.members),
      })),
      jobs: recentJobs.map((row) => ({
        id: row.id,
        orgName: row.org_name,
        provider: row.provider,
        state: row.state,
        detail: row.detail,
      })),
      audit: auditRows.map((row) => ({
        id: row.id,
        actor: row.actor,
        action: row.action,
        target: row.target,
        reason: row.reason,
        result: row.result,
        createdAt: asIso(row.created_at) ?? "",
      })),
    };
  });

export const setPlatformRole = createServerFn({ method: "POST" })
  .validator((input: { userId?: string; role?: string; reason?: string }) => ({
    userId: clip(input?.userId, 80),
    role: clip(input?.role, 20),
    reason: clip(input?.reason, 300),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    platformRate(context.userId);
    const actorRole = await platformRoleOf(sql, context.userId);
    const decision = assignDecision({ actorRole, actorId: context.userId, targetId: data.userId, nextRole: data.role || "none" }) as { ok: boolean; error?: string };
    if (!decision.ok) return { ok: false, error: decision.error || "Not allowed." };
    if (data.reason.trim().length < 8) return { ok: false, error: "Enter a reason of at least 8 characters." };
    const users = await sql<{ id: string; email: string }>`select id, email from "user" where id = ${data.userId}`;
    if (!users[0]) return { ok: false, error: "That login does not exist." };
    if (data.role === "none") await sql`delete from platform_admins where user_id = ${data.userId}`;
    else {
      await sql`
        insert into platform_admins (user_id, role) values (${data.userId}, ${data.role})
        on conflict (user_id) do update set role = ${data.role}
      `;
    }
    await platformAudit(sql, context.userId, "role.changed", users[0].email, data.reason, data.role || "removed");
    return { ok: true };
  });

export const startSupport = createServerFn({ method: "POST" })
  .validator((input: { orgId?: string; reason?: string; minutes?: number }) => ({
    orgId: clip(input?.orgId, 80),
    reason: clip(input?.reason, 300),
    minutes: Math.min(60, Math.max(0, num(input?.minutes))),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    platformRate(context.userId);
    const role = await platformRoleOf(sql, context.userId);
    const decision = supportDecision({ role, reason: data.reason, minutes: data.minutes || 15 }) as { ok: boolean; error?: string; minutes?: number; reason?: string };
    if (!decision.ok || !decision.reason || !decision.minutes) return { ok: false, error: decision.error || "Not allowed." };
    const orgs = await sql<{ id: string }>`select id from organizations where id = ${data.orgId}`;
    if (!orgs[0]) return { ok: false, error: "That workspace does not exist." };
    await sql`update support_sessions set ended_at = now() where actor_id = ${context.userId} and ended_at is null`;
    const sessionId = id();
    await sql`
      insert into support_sessions (id, actor_id, org_id, reason, expires_at)
      values (${sessionId}, ${context.userId}, ${data.orgId}, ${decision.reason}, now() + (${String(decision.minutes)} || ' minutes')::interval)
    `;
    await platformAudit(sql, context.userId, "support.started", data.orgId, decision.reason, `${decision.minutes}m`);
    return { ok: true, id: sessionId };
  });

export const endSupport = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<Result> => {
    const sql = await getSql();
    const role = await platformRoleOf(sql, context.userId);
    if (!platformCan(role, "support.open")) fail("Your platform role cannot close a support session.");
    await sql`update support_sessions set ended_at = now() where actor_id = ${context.userId} and ended_at is null`;
    await platformAudit(sql, context.userId, "support.ended", context.userId, "", "ended");
    return { ok: true };
  });

export const setPlatformFlag = createServerFn({ method: "POST" })
  .validator((input: { key?: string; enabled?: boolean; confirm?: string }) => ({
    key: clip(input?.key, 40),
    enabled: Boolean(input?.enabled),
    confirm: clip(input?.confirm, 40),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    platformRate(context.userId);
    const role = await platformRoleOf(sql, context.userId);
    const allowed = platformCan(role, "flags.write") || (data.key === "publishing" && platformCan(role, "publishing.control")) || (data.key === "integrations" && platformCan(role, "integrations.write"));
    if (!allowed) fail("Your platform role cannot change that switch.");
    if (!(FLAG_KEYS as readonly string[]).includes(data.key)) return { ok: false, error: "Unknown switch." };
    if (!data.enabled && data.confirm !== "PAUSE") return { ok: false, error: "Type PAUSE to turn a switch off." };
    await sql`
      insert into feature_flags (key, enabled, updated_by, updated_at)
      values (${data.key}, ${data.enabled}, ${context.userId}, now())
      on conflict (key) do update set enabled = ${data.enabled}, updated_by = ${context.userId}, updated_at = now()
    `;
    await platformAudit(sql, context.userId, "flag.changed", data.key, data.enabled ? "turned on" : "PAUSE", data.enabled ? "on" : "off");
    return { ok: true };
  });

export const recordAdjustment = createServerFn({ method: "POST" })
  .validator((input: { orgId?: string; kind?: string; amountCents?: number; reason?: string; plan?: string }) => ({
    orgId: clip(input?.orgId, 80),
    kind: clip(input?.kind, 20),
    amountCents: Math.min(1_000_000_00, Math.max(0, num(input?.amountCents))),
    reason: clip(input?.reason, 300),
    plan: clip(input?.plan, 20),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    platformRate(context.userId);
    if (!platformCan(await platformRoleOf(sql, context.userId), "billing.adjust")) fail("Your platform role cannot adjust billing.");
    if (data.reason.trim().length < 8) return { ok: false, error: "Enter a reason of at least 8 characters." };
    const orgs = await sql<{ id: string }>`select id from organizations where id = ${data.orgId}`;
    if (!orgs[0]) return { ok: false, error: "That workspace does not exist." };
    if (data.kind === "plan") {
      if (data.plan !== "trial" && data.plan !== "studio" && data.plan !== "agency") return { ok: false, error: "Unknown plan." };
      await sql`update organizations set plan = ${data.plan} where id = ${data.orgId}`;
    } else if (data.kind !== "credit") {
      return { ok: false, error: "Use a credit note or a plan change. No card is charged." };
    }
    await sql`
      insert into billing_adjustments (id, actor_id, org_id, kind, amount_cents, reason, result)
      values (${id()}, ${context.userId}, ${data.orgId}, ${data.kind}, ${data.kind === "credit" ? data.amountCents : null}, ${data.reason}, 'recorded')
    `;
    await platformAudit(sql, context.userId, "billing.adjusted", data.orgId, data.reason, data.kind === "plan" ? data.plan : `${data.amountCents} cents recorded, not charged`);
    return { ok: true };
  });

export const listPlatformPublishJobs = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    if (!platformCan(await platformRoleOf(sql, context.userId), "publishing.read")) fail("Your platform role cannot see publishing jobs.");
    const counts = await sql<{ state: string; n: number }>`select state, count(*)::int as n from publish_jobs group by state`;
    const jobs = await sql<{ id: string; org_name: string; provider: string; state: string; detail: string }>`
      select j.id, o.name as org_name, j.provider, j.state, j.detail
      from publish_jobs j
      join organizations o on o.id = j.org_id
      order by j.updated_at desc
      limit 50
    `;
    return {
      counts: counts.map((row) => ({ state: row.state, count: Number(row.n) })),
      jobs: jobs.map((row) => ({
        id: row.id,
        orgName: row.org_name,
        provider: row.provider,
        state: row.state,
        detail: row.detail,
      })),
    };
  });

export const listPlatformOrgs = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const role = await platformRoleOf(sql, context.userId);
    if (!platformCan(role, "support.open") && !platformCan(role, "publishing.read")) fail("Your platform role cannot open a support session.");
    return sql<{ id: string; name: string }>`select id, name from organizations order by name limit 80`;
  });

export const listBillingNotes = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    if (!platformCan(await platformRoleOf(sql, context.userId), "billing.adjust")) fail("Your platform role cannot adjust billing.");
    const organizations = await sql<{ id: string; name: string; plan: string }>`select id, name, plan from organizations order by name limit 80`;
    const notes = await sql<{ id: string; org_name: string; kind: string; amount_cents: number | null; reason: string; result: string; created_at: unknown }>`
      select b.id, o.name as org_name, b.kind, b.amount_cents, b.reason, b.result, b.created_at
      from billing_adjustments b
      join organizations o on o.id = b.org_id
      order by b.created_at desc
      limit 50
    `;
    return {
      organizations,
      notes: notes.map((row) => ({
        id: row.id,
        orgName: row.org_name,
        kind: row.kind,
        amountCents: row.amount_cents,
        reason: row.reason,
        result: row.result,
        createdAt: asIso(row.created_at) ?? "",
      })),
    };
  });

export const createOrg = createServerFn({ method: "POST" })
  .validator((input: { name: string }) => ({ name: clip(input?.name, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    if (!data.name) return { ok: false, error: "Name the workspace." };
    const count = await countOf(sql, "select count(*) as n from memberships where user_id = $1 and status = 'active'", context.userId);
    if (count >= 5) return { ok: false, error: "You can belong to 5 workspaces." };
    const user = await caller(sql, context.userId);
    const orgId = id();
    await sql`
      insert into organizations (id, name, slug, owner_user_id) values (${orgId}, ${data.name}, ${"w-" + orgId.slice(0, 8)}, ${context.userId})
    `;
    await sql`
      insert into memberships (id, org_id, user_id, email, role, status)
      values (${id()}, ${orgId}, ${context.userId}, ${user.email}, 'owner', 'active')
    `;
    await sql`insert into brands (id, org_id, name) values (${id()}, ${orgId}, 'Primary brand')`;
    return { ok: true, id: orgId };
  });

export const markNotificationsRead = createServerFn({ method: "POST" })
  .validator((input: { orgId: string }) => ({ orgId: clip(input?.orgId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "read");
    await sql`update notifications set read = true where org_id = ${access.org.id} and user_id = ${context.userId}`;
    return { ok: true };
  });

export const addListening = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; keyword: string; note: string }) => ({
    orgId: clip(input?.orgId, 80),
    keyword: clip(input?.keyword, 80),
    note: clip(input?.note, 240),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "write");
    if (!data.keyword) return { ok: false, error: "Enter a keyword." };
    const listenId = id();
    await sql`insert into listening_queries (id, org_id, keyword, note) values (${listenId}, ${access.org.id}, ${data.keyword}, ${data.note})`;
    return { ok: true, id: listenId };
  });

export const deleteListening = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; listenId: string }) => ({ orgId: clip(input?.orgId, 80), listenId: clip(input?.listenId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "write");
    await sql`delete from listening_queries where id = ${data.listenId} and org_id = ${access.org.id}`;
    return { ok: true };
  });

export const loadSample = createServerFn({ method: "POST" })
  .validator((input: { orgId: string }) => ({ orgId: clip(input?.orgId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "write");
    const existing = await sql`select id from brands where org_id = ${access.org.id} and is_sample = true`;
    if (existing[0]) return { ok: false, error: "Sample content is already loaded." };
    const brandId = id();
    const campaignId = id();
    await sql`
      insert into brands (id, org_id, name, industry, audience, voice, is_sample)
      values (${brandId}, ${access.org.id}, 'Northline Coffee', 'Cafe', 'Weekday regulars', 'Warm, short, specific. No hype.', true)
    `;
    await sql`
      insert into social_accounts (id, org_id, brand_id, provider, handle, display_name, status, is_sample)
      values (${id()}, ${access.org.id}, ${brandId}, 'instagram', 'northline.sample', 'Northline', 'sandbox', true)
    `;
    await sql`
      insert into campaigns (id, org_id, brand_id, name, objective, status, is_sample, kpi_name, kpi_target, kpi_actual)
      values (${campaignId}, ${access.org.id}, ${brandId}, 'SAMPLE weekday pastry', 'Introduce the fig tart', 'active', true, 'Manual notes', 'Not a platform metric', '')
    `;
    const mk = async (status: string, caption: string, when: string | null, provider: string) => {
      const postId = id();
      await sql`
        insert into posts (id, org_id, brand_id, campaign_id, status, master_caption, scheduled_at, timezone, is_sample, created_by, updated_by)
        values (${postId}, ${access.org.id}, ${brandId}, ${campaignId}, ${status}, ${caption}, ${when}, ${access.org.timezone}, true, ${context.userId}, ${context.userId})
      `;
      await sql`
        insert into post_variants (id, post_id, org_id, provider, caption)
        values (${id()}, ${postId}, ${access.org.id}, ${provider}, ${caption})
      `;
      if (status === "pending_approval") {
        await sql`
          insert into approvals (id, post_id, org_id, status, actor_user_id)
          values (${id()}, ${postId}, ${access.org.id}, 'pending', ${context.userId})
        `;
      }
    };
    await mk("draft", "SAMPLE. Draft caption for the fig tart. Not a live post.", null, "instagram");
    await mk("pending_approval", "SAMPLE. Waiting on approval for Thursday's tart photo.", null, "facebook");
    await mk("approved", "SAMPLE. Approved line about the 8 a.m. batch.", null, "linkedin");
    const soon = new Date(Date.now() - 60_000).toISOString();
    await mk("scheduled", "SAMPLE. This queued item should become a sandbox record, not a live post.", soon, "x");
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
    const next = zonedLocalToIso(`${dayKey(tomorrow, access.org.timezone)}T09:00`, access.org.timezone);
    await mk("scheduled", "SAMPLE. Tomorrow morning note. Still not sent anywhere.", next, "threads");
    const threadId = id();
    await sql`
      insert into inbox_threads (id, org_id, provider, author, subject, status, is_sample)
      values (${threadId}, ${access.org.id}, 'instagram', 'SAMPLE guest', 'SAMPLE question about the tart', 'open', true)
    `;
    await sql`
      insert into inbox_messages (id, thread_id, org_id, body, direction, author)
      values (${id()}, ${threadId}, ${access.org.id}, ${"SAMPLE. Logged by hand. This message did not come from Instagram."}, 'inbound', 'SAMPLE guest')
    `;
    await sweep(sql, access.org.id, context.userId);
    await audit(sql, access.org.id, context.userId, "sample.loaded", "organization", access.org.id, "Labeled sample content");
    return { ok: true };
  });

export const purgeSample = createServerFn({ method: "POST" })
  .validator((input: { orgId: string }) => ({ orgId: clip(input?.orgId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<Result> => {
    const sql = await getSql();
    const access = await gate(sql, context.userId, data.orgId, "write");
    await sql`delete from posts where org_id = ${access.org.id} and is_sample = true`;
    await sql`delete from inbox_threads where org_id = ${access.org.id} and is_sample = true`;
    await sql`delete from social_accounts where org_id = ${access.org.id} and is_sample = true`;
    await sql`delete from campaigns where org_id = ${access.org.id} and is_sample = true`;
    await sql`delete from brands where org_id = ${access.org.id} and is_sample = true`;
    await sql`delete from media_assets where org_id = ${access.org.id} and is_sample = true`;
    await audit(sql, access.org.id, context.userId, "sample.purged", "organization", access.org.id, "Sample content removed");
    return { ok: true };
  });

function geminiImage(value: unknown): { mime: string; data: string } | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const direct = (row.output_image ?? row.outputImage) as Record<string, unknown> | undefined;
  if (direct && typeof direct.data === "string" && direct.data.length > 32) {
    return { mime: String(direct.mime_type ?? direct.mimeType ?? "image/png").split(";")[0], data: direct.data };
  }
  if (row.type === "image" && typeof row.data === "string" && row.data.length > 32) {
    return { mime: String(row.mime_type ?? row.mimeType ?? "image/png").split(";")[0], data: row.data };
  }
  for (const child of Object.values(row)) {
    if (!child || typeof child !== "object") continue;
    const found = Array.isArray(child) ? child.map(geminiImage).find(Boolean) : geminiImage(child);
    if (found) return found;
  }
  return null;
}

function scrubPrompt(text: string) {
  return text.replace(/\b(?:sk-|AIza|bearer\s+|eyJ)[A-Za-z0-9_\-.]{8,}/gi, "[redacted]");
}

async function aiGate(sql: Sql, userId: string, orgId: string, metric: "ai" | "images") {
  const access = await gate(sql, userId, orgId, "write");
  if (!(await flagEnabled(sql, "ai"))) return { access, key: "", provider: "" as const, error: "AI is paused by a platform switch. Nothing was sent." };
  const key = process.env.GEMINI_API_KEY?.trim() ?? "";
  const provider = key ? "gemini" as const : "";
  if (!key) return { access, key: "", provider, error: "AI is not available in this environment." };
  const plan = planById(access.org.plan);
  const used = await usageAmount(sql, access.org.id, metric);
  const limit = metric === "ai" ? plan.aiPerMonth : plan.imagesPerMonth;
  if (used >= limit) return { access, key: "", provider, error: `${metric === "ai" ? "AI request" : "Image"} limit reached (${limit} on this plan).` };
  const budgetRows = await sql<{ ai_budget_cents: number }>`select ai_budget_cents from organizations where id = ${access.org.id}`;
  const spentRows = await sql<{ n: number }>`
    select coalesce(sum(cost_micros), 0)::int as n from ai_ledger
    where org_id = ${access.org.id} and priced = true and created_at >= date_trunc('month', now())
  `;
  const budget = Number(budgetRows[0]?.ai_budget_cents ?? 2000);
  const spent = Math.round(Number(spentRows[0]?.n ?? 0) / 10_000);
  if (spent >= budget) return { access, key: "", provider: "" as const, error: `Estimated AI budget reached (${budget} cents this month). Nothing was sent.` };
  return { access, key, provider, error: "" };
}

function readUsage(body: unknown) {
  const row = body && typeof body === "object" ? body as { usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number } } : {};
  if (row.usageMetadata) return { input: Number(row.usageMetadata.promptTokenCount ?? 0), output: Number(row.usageMetadata.candidatesTokenCount ?? 0) };
  return { input: 0, output: 0 };
}

async function recordAi(sql: Sql, orgId: string, userId: string, feature: string, provider: string, model: string, body: unknown) {
  const usage = readUsage(body);
  const rates = await sql<{ input_micros_per_mtok: number; output_micros_per_mtok: number }>`
    select input_micros_per_mtok, output_micros_per_mtok from ai_rates where provider = ${provider} and model = ${model}
  `;
  const rate = rates[0];
  const micros = rate ? costMicros(usage.input, usage.output, Number(rate.input_micros_per_mtok), Number(rate.output_micros_per_mtok)) : 0;
  const priced = Boolean(rate) && (usage.input > 0 || usage.output > 0);
  await sql`
    insert into ai_ledger (id, org_id, user_id, feature, provider, model, input_tokens, output_tokens, cost_micros, priced, estimated_cents)
    values (
      ${id()}, ${orgId}, ${userId}, ${feature}, ${provider}, ${model},
      ${usage.input}, ${usage.output}, ${priced ? micros : 0}, ${priced}, ${priced ? Math.round(micros / 10_000) : 0}
    )
  `;
}

export const generateCopy = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = rec(input);
    return {
      orgId: clip(row.orgId, 80),
      kind: clip(row.kind, 40) || "captions",
      brief: clip(row.brief, 2000),
      provider: clip(row.provider, 40),
      brandId: clip(row.brandId, 80) || null,
    };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const ready = await aiGate(sql, context.userId, data.orgId, "ai");
    if (ready.error) return { ok: false as const, error: ready.error };
    if (!data.brief) return { ok: false as const, error: "Describe what you want." };
    const brandRows = data.brandId
      ? await sql<{ name: string; voice: string; audience: string; guidelines: string }>`
          select name, voice, audience, guidelines from brands where id = ${data.brandId} and org_id = ${ready.access.org.id}
        `
      : [];
    const brand = brandRows[0];
    const spec = providerById(data.provider);
    const brief = scrubPrompt(data.brief);
    const system = [
      "You draft social copy the user will edit. Do not invent statistics, prices, reviews, or performance claims.",
      "Do not say a post will get engagement or conversions. If a fact was not provided, leave it out.",
      "Return plain text only.",
      spec ? `Target network: ${spec.label}. Stay under ${spec.captionMax} characters.` : "No single network was selected.",
      brand ? `Brand: ${brand.name}. Audience: ${scrubPrompt(brand.audience)}. Voice: ${scrubPrompt(brand.voice)}. Guidelines: ${scrubPrompt(brand.guidelines)}.` : "",
    ].filter(Boolean).join("\n");
    const task =
      data.kind === "ideas"
        ? "Give 5 content ideas."
        : data.kind === "hashtags"
          ? "Suggest hashtags only, and say they are untested."
          : data.kind === "plan"
            ? "Give a one-week outline. Do not claim these are best times based on data."
            : data.kind === "script"
              ? "Write a short video script with spoken lines and on-screen text."
              : data.kind === "rewrite"
                ? "Rewrite the brief for the target network."
                : "Write 3 caption options.";
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_TEXT_MODEL?.trim() || "gemini-3.8-flash"}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": ready.key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: `${task}\n\n${brief}` }] }],
        generationConfig: { maxOutputTokens: 700 },
      }),
      signal: AbortSignal.timeout(40_000),
    });
    if (!res.ok) return { ok: false as const, error: `AI request failed (${res.status}). Nothing was saved.` };
    const body = await res.json() as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = body.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
    if (!text.trim()) return { ok: false as const, error: "AI returned an empty draft." };
    await bump(sql, ready.access.org.id, "ai");
    const model = process.env.GEMINI_TEXT_MODEL?.trim() || "gemini-3.8-flash";
    await recordAi(sql, ready.access.org.id, context.userId, data.kind, ready.provider, model, body);
    await sql`
      insert into ai_runs (id, org_id, user_id, kind, prompt, output)
      values (${id()}, ${ready.access.org.id}, ${context.userId}, ${data.kind}, ${data.brief}, ${text.slice(0, 8000)})
    `;
    await audit(sql, ready.access.org.id, context.userId, "ai.draft", "ai", "", data.kind);
    return { ok: true as const, text };
  });

function weekDrafts(text: string, maxCaption: number) {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end <= start) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: { caption: string; note: string }[] = [];
  for (const item of parsed.slice(0, 5)) {
    const row = rec(item);
    const caption = clip(row.caption, maxCaption);
    if (caption.length < 12) continue;
    out.push({ caption, note: clip(row.note, 240) });
  }
  return out;
}

export const draftWeek = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const row = rec(input);
    return {
      orgId: clip(row.orgId, 80),
      brief: clip(row.brief, 2000),
      provider: clip(row.provider, 40),
      brandId: clip(row.brandId, 80) || null,
    };
  })
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const ready = await aiGate(sql, context.userId, data.orgId, "ai");
    if (ready.error) return { ok: false as const, error: ready.error };
    if (data.brief.length < 8) return { ok: false as const, error: "Describe the week in a sentence." };
    const spec = providerById(data.provider);
    if (!spec) return { ok: false as const, error: "Choose a network." };
    await ownedBrand(sql, ready.access.org.id, data.brandId);
    const brandRows = data.brandId
      ? await sql<{ name: string; voice: string; audience: string; guidelines: string }>`
          select name, voice, audience, guidelines from brands where id = ${data.brandId} and org_id = ${ready.access.org.id}
        `
      : [];
    const calendar = await sql<{ status: string; master_caption: string; scheduled_at: unknown }>`
      select status, master_caption, scheduled_at from posts
      where org_id = ${ready.access.org.id}
      order by coalesce(scheduled_at, updated_at) desc
      limit 12
    `;
    const library = await sql<{ name: string; alt: string }>`
      select name, alt from media_assets
      where org_id = ${ready.access.org.id} and data_url is not null
      order by created_at desc
      limit 8
    `;
    const accounts = await sql<{ id: string }>`
      select id from social_accounts
      where org_id = ${ready.access.org.id} and provider = ${spec.id} and status in ('sandbox', 'connected')
      order by created_at
      limit 1
    `;
    const brand = brandRows[0];
    const contextText = [
      brand ? `Brand: ${brand.name}. Audience: ${scrubPrompt(brand.audience)}. Voice: ${scrubPrompt(brand.voice)}. Guidelines: ${scrubPrompt(brand.guidelines)}.` : "No brand was selected.",
      `Network: ${spec.label}. Stay under ${spec.captionMax} characters.`,
      calendar.length
        ? `Already on the desk:\n${calendar.map((post) => `${post.status}${post.scheduled_at ? ` ${String(post.scheduled_at).slice(0, 10)}` : ""}: ${scrubPrompt(String(post.master_caption)).slice(0, 140)}`).join("\n")}`
        : "The calendar has no posts yet.",
      library.length
        ? `Library files (names only, do not claim they are attached): ${library.map((file) => scrubPrompt(file.name || file.alt)).filter(Boolean).slice(0, 8).join(", ")}.`
        : "The library has no images.",
    ].join("\n\n");
    const system = [
      "You prepare social drafts a person will edit. Do not invent statistics, prices, reviews, or performance claims.",
      "Do not say a post is scheduled, approved, or published. Do not name a best time.",
      "Return a JSON array of exactly 5 objects and no other text.",
      'Each object is {"caption":"...","note":"one short reason it fits the week"}.',
    ].join(" ");
    const task = `Goal for the week:\n${scrubPrompt(data.brief)}\n\n${contextText}`;
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_TEXT_MODEL?.trim() || "gemini-3.8-flash"}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": ready.key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: task }] }],
        generationConfig: { maxOutputTokens: 1800 },
      }),
      signal: AbortSignal.timeout(40_000),
    });
    if (!res.ok) return { ok: false as const, error: `AI request failed (${res.status}). Nothing was saved.` };
    const body = await res.json() as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = body.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
    const drafts = weekDrafts(text, Math.min(spec.captionMax, 2000));
    if (drafts.length < 3) return { ok: false as const, error: "The agent did not return usable drafts. Nothing was saved." };
    await bump(sql, ready.access.org.id, "ai");
    const saved: { id: string; caption: string }[] = [];
    const accountId = accounts[0]?.id ?? null;
    for (const draft of drafts) {
      const postId = id();
      const notes = `Draft agent. Not queued. ${draft.note}`.slice(0, 4000);
      await sql`
        insert into posts (
          id, org_id, brand_id, campaign_id, status, master_caption, notes, tags, scheduled_at, timezone, created_by, updated_by
        ) values (
          ${postId}, ${ready.access.org.id}, ${data.brandId}, ${null}, 'draft', ${draft.caption},
          ${notes}, ${"agent"}, ${null}, ${ready.access.org.timezone}, ${context.userId}, ${context.userId}
        )
      `;
      await sql`
        insert into post_variants (id, post_id, org_id, provider, account_id, caption, title, alt_text, media_ids)
        values (${id()}, ${postId}, ${ready.access.org.id}, ${spec.id}, ${accountId}, ${draft.caption}, ${""}, ${""}, ${""})
      `;
      saved.push({ id: postId, caption: draft.caption });
    }
    const model = process.env.GEMINI_TEXT_MODEL?.trim() || "gemini-3.8-flash";
    await recordAi(sql, ready.access.org.id, context.userId, "draft-week", ready.provider, model, body);
    await audit(sql, ready.access.org.id, context.userId, "ai.draft_week", "post", saved[0]?.id ?? "", `${saved.length} drafts saved. None queued.`);
    await notifyChats(sql, ready.access.org.id, "Drafts saved", `${saved.length} drafts were saved for review. Nothing was queued.`);
    return { ok: true as const, count: saved.length, captions: saved.map((post) => post.caption) };
  });

export const generateImage = createServerFn({ method: "POST" })
  .validator((input: { orgId: string; prompt: string }) => ({ orgId: clip(input?.orgId, 80), prompt: clip(input?.prompt, 500) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const ready = await aiGate(sql, context.userId, data.orgId, "images");
    if (ready.error) return { ok: false as const, error: ready.error };
    if (data.prompt.length < 8) return { ok: false as const, error: "Describe the image in a sentence." };
    const prompt = scrubPrompt(data.prompt);
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": ready.key },
      body: JSON.stringify({
        model: process.env.GEMINI_IMAGE_MODEL?.trim() || "gemini-nano-banana-2.1",
        input: [{ type: "text", text: prompt }],
        response_format: { type: "image", aspect_ratio: "1:1", image_size: "1K" },
      }),
      signal: AbortSignal.timeout(50_000),
    });
    if (!res.ok) return { ok: false as const, error: `Image request failed (${res.status}).` };
    const body: unknown = await res.json();
    const image = geminiImage(body);
    if (!image) return { ok: false as const, error: "Image request returned no file." };
    const mime = image.mime;
    const bytes = Buffer.from(image.data, "base64");
    if (!IMAGE_MIMES.has(mime) && mime !== "image/jpg") {
      return { ok: false as const, error: "The image format could not be stored." };
    }
    const storedMime = mime === "image/jpg" ? "image/jpeg" : mime;
    if (bytes.length > 1_000_000) return { ok: false as const, error: "The image was too large to store." };
    const plan = planById(ready.access.org.plan);
    const used = await countOf(sql, "select coalesce(sum(size_bytes), 0) as n from media_assets where org_id = $1 and data_url is not null", ready.access.org.id);
    if (used + bytes.length > plan.mediaBytes) return { ok: false as const, error: "Media storage limit reached." };
    await bump(sql, ready.access.org.id, "images");
    const imageModel = process.env.GEMINI_IMAGE_MODEL?.trim() || "gemini-nano-banana-2.1";
    await recordAi(sql, ready.access.org.id, context.userId, "image", ready.provider, imageModel, body);
    const dataUrl = `data:${storedMime};base64,${bytes.toString("base64")}`;
    const mediaId = id();
    await sql`
      insert into media_assets (id, org_id, name, mime, size_bytes, alt, folder, data_url, storage_note, created_by)
      values (${mediaId}, ${ready.access.org.id}, ${"AI image"}, ${storedMime}, ${bytes.length}, ${""}, 'AI', ${dataUrl}, ${"Generated. Review before use."}, ${context.userId})
    `;
    await audit(sql, ready.access.org.id, context.userId, "ai.image", "media", mediaId, "Image stored in the library");
    return { ok: true as const, mediaId };
  });
