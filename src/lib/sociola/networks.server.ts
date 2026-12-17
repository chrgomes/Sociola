import { createHash, randomBytes } from "node:crypto";
import { getRequest } from "@tanstack/react-start/server";
import { getSql, type Sql } from "@/lib/db";
import { getSessionUser } from "@/lib/auth/verify.server";
import { can, isRole, planById, providerById } from "@/lib/sociola/domain";
import { NETWORKS, callbackPath, networkById, type NetworkSpec } from "@/lib/sociola/networks";

type Result = { ok: true; url: string } | { ok: false; error: string };
type Attempt = { outcome: "sent" | "not_sent" | "failed" | "ambiguous"; detail: string };

function env(name: string) {
  return process.env[name]?.trim() ?? "";
}

export function appOrigin(request?: Request) {
  const configured = env("APP_URL").replace(/\/$/, "");
  if (configured) return configured;
  if (request) return new URL(request.url).origin;
  return "http://localhost:8080";
}

export function keyStatus() {
  return Object.fromEntries(NETWORKS.map((item) => [item.id, Boolean(env(item.clientIdEnv) && env(item.clientSecretEnv))]));
}

function redirectUri(origin: string, id: string) {
  return `${origin}${callbackPath(id)}`;
}

function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

function authorizeUrl(spec: NetworkSpec, origin: string, state: string, challenge: string) {
  const id = env(spec.clientIdEnv);
  const back = redirectUri(origin, spec.id);
  const q = new URLSearchParams({ redirect_uri: back, state, response_type: "code" });
  if (spec.id === "tiktok") {
    q.set("client_key", id);
    q.set("scope", spec.scopes);
    q.set("code_challenge", challenge);
    q.set("code_challenge_method", "S256");
    return `https://www.tiktok.com/v2/auth/authorize/?${q}`;
  }
  q.set("client_id", id);
  q.set("scope", spec.scopes);
  if (spec.pkce) {
    q.set("code_challenge", challenge);
    q.set("code_challenge_method", "S256");
  }
  if (spec.id === "instagram") return `https://www.instagram.com/oauth/authorize?${q}`;
  if (spec.id === "facebook") return `https://www.facebook.com/v21.0/dialog/oauth?${q}`;
  if (spec.id === "linkedin") return `https://www.linkedin.com/oauth/v2/authorization?${q}`;
  if (spec.id === "pinterest") return `https://www.pinterest.com/oauth/?${q}`;
  if (spec.id === "x") return `https://twitter.com/i/oauth2/authorize?${q}`;
  if (spec.id === "threads") return `https://threads.net/oauth/authorize?${q}`;
  q.set("access_type", "offline");
  q.set("prompt", "consent");
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text.slice(0, 300) };
  }
}

function problem(body: unknown, status: number) {
  if (body && typeof body === "object") {
    const row = body as Record<string, unknown>;
    if (typeof row.error_description === "string") return row.error_description.slice(0, 240);
    if (typeof row.message === "string") return row.message.slice(0, 240);
    const err = row.error;
    if (typeof err === "string") return err.slice(0, 240);
    if (err && typeof err === "object" && "message" in err) return String((err as { message: unknown }).message).slice(0, 240);
  }
  return `The network returned ${status}.`;
}

async function postForm(url: string, body: URLSearchParams, headers: Record<string, string> = {}) {
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...headers }, body });
  const json = await readJson(response);
  if (!response.ok) throw new Error(problem(json, response.status));
  return json as Record<string, unknown>;
}

async function getJson(url: string, token = "") {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(url, { headers });
  const json = await readJson(response);
  if (!response.ok) throw new Error(problem(json, response.status));
  return json as Record<string, unknown>;
}

function handleOf(value: string) {
  return value.replace(/^@/, "").trim().toLowerCase().replace(/\s+/g, "").slice(0, 80) || "account";
}

type Profile = { handle: string; displayName: string; externalId: string; accessToken: string; refreshToken: string; scopes: string };

async function exchange(spec: NetworkSpec, origin: string, code: string, verifier: string): Promise<Profile> {
  const clientId = env(spec.clientIdEnv);
  const secret = env(spec.clientSecretEnv);
  const back = redirectUri(origin, spec.id);
  if (spec.id === "instagram") {
    const token = await postForm("https://api.instagram.com/oauth/access_token", new URLSearchParams({ client_id: clientId, client_secret: secret, grant_type: "authorization_code", redirect_uri: back, code }));
    let access = String(token.access_token ?? "");
    const userId = String(token.user_id ?? "");
    const long = await fetch(`https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=${encodeURIComponent(secret)}&access_token=${encodeURIComponent(access)}`);
    if (long.ok) {
      const json = (await long.json()) as { access_token?: string };
      if (json.access_token) access = json.access_token;
    }
    const me = await getJson(`https://graph.instagram.com/v21.0/me?fields=user_id,username&access_token=${encodeURIComponent(access)}`);
    const username = String(me.username ?? userId);
    return { handle: handleOf(username), displayName: username, externalId: String(me.user_id ?? userId), accessToken: access, refreshToken: "", scopes: spec.scopes };
  }
  if (spec.id === "facebook") {
    const token = await getJson(`https://graph.facebook.com/v21.0/oauth/access_token?client_id=${encodeURIComponent(clientId)}&client_secret=${encodeURIComponent(secret)}&redirect_uri=${encodeURIComponent(back)}&code=${encodeURIComponent(code)}`);
    const userToken = String(token.access_token ?? "");
    const pages = await getJson(`https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token&access_token=${encodeURIComponent(userToken)}`, "");
    const page = Array.isArray(pages.data) ? (pages.data[0] as Record<string, unknown> | undefined) : undefined;
    if (!page?.id || !page.access_token) throw new Error("No Facebook Page was returned. The app needs a Page you manage.");
    const name = String(page.name ?? page.id);
    return { handle: handleOf(name), displayName: name, externalId: String(page.id), accessToken: String(page.access_token), refreshToken: "", scopes: spec.scopes };
  }
  if (spec.id === "threads") {
    const token = await postForm("https://graph.threads.net/oauth/access_token", new URLSearchParams({ client_id: clientId, client_secret: secret, grant_type: "authorization_code", redirect_uri: back, code }));
    const access = String(token.access_token ?? "");
    const me = await getJson(`https://graph.threads.net/v1.0/me?fields=id,username&access_token=${encodeURIComponent(access)}`);
    const username = String(me.username ?? me.id ?? "threads");
    return { handle: handleOf(username), displayName: username, externalId: String(me.id ?? ""), accessToken: access, refreshToken: "", scopes: spec.scopes };
  }
  if (spec.id === "linkedin") {
    const token = await postForm("https://www.linkedin.com/oauth/v2/accessToken", new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: back, client_id: clientId, client_secret: secret }));
    const access = String(token.access_token ?? "");
    const me = await getJson("https://api.linkedin.com/v2/userinfo", access);
    const name = String(me.name ?? me.email ?? me.sub ?? "linkedin");
    return { handle: handleOf(name), displayName: name, externalId: String(me.sub ?? ""), accessToken: access, refreshToken: String(token.refresh_token ?? ""), scopes: spec.scopes };
  }
  if (spec.id === "x") {
    const basic = Buffer.from(`${clientId}:${secret}`).toString("base64");
    const token = await postForm("https://api.x.com/2/oauth2/token", new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: back, code_verifier: verifier }), { authorization: `Basic ${basic}` });
    const access = String(token.access_token ?? "");
    const me = await getJson("https://api.x.com/2/users/me", access);
    const data = (me.data ?? {}) as Record<string, unknown>;
    const username = String(data.username ?? data.id ?? "x");
    return { handle: handleOf(username), displayName: String(data.name ?? username), externalId: String(data.id ?? ""), accessToken: access, refreshToken: String(token.refresh_token ?? ""), scopes: spec.scopes };
  }
  if (spec.id === "tiktok") {
    const token = await postForm("https://open.tiktokapis.com/v2/oauth/token/", new URLSearchParams({ client_key: clientId, client_secret: secret, code, grant_type: "authorization_code", redirect_uri: back, code_verifier: verifier }));
    const access = String(token.access_token ?? "");
    const info = await getJson("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,username", access);
    const data = ((info.data as Record<string, unknown> | undefined)?.user ?? {}) as Record<string, unknown>;
    const username = String(data.username ?? data.display_name ?? token.open_id ?? "tiktok");
    return { handle: handleOf(username), displayName: String(data.display_name ?? username), externalId: String(data.open_id ?? token.open_id ?? ""), accessToken: access, refreshToken: String(token.refresh_token ?? ""), scopes: spec.scopes };
  }
  if (spec.id === "pinterest") {
    const basic = Buffer.from(`${clientId}:${secret}`).toString("base64");
    const token = await postForm("https://api.pinterest.com/v5/oauth/token", new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: back }), { authorization: `Basic ${basic}` });
    const access = String(token.access_token ?? "");
    const me = await getJson("https://api.pinterest.com/v5/user_account", access);
    const username = String(me.username ?? "pinterest");
    return { handle: handleOf(username), displayName: username, externalId: String(me.id ?? username), accessToken: access, refreshToken: String(token.refresh_token ?? ""), scopes: spec.scopes };
  }
  const token = await postForm("https://oauth2.googleapis.com/token", new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: back, client_id: clientId, client_secret: secret }));
  const access = String(token.access_token ?? "");
  const me = await getJson("https://www.googleapis.com/oauth2/v2/userinfo", access);
  let externalId = String(me.id ?? "");
  let name = String(me.name ?? me.email ?? "google");
  if (spec.id === "youtube") {
    const channel = await getJson("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", access);
    const first = Array.isArray(channel.items) ? (channel.items[0] as Record<string, unknown> | undefined) : undefined;
    const snippet = (first?.snippet ?? {}) as Record<string, unknown>;
    if (first?.id) externalId = String(first.id);
    if (snippet.title) name = String(snippet.title);
  }
  if (spec.id === "google_business") {
    try {
      const accounts = await getJson("https://mybusinessaccountmanagement.googleapis.com/v1/accounts", access);
      const account = Array.isArray(accounts.accounts) ? (accounts.accounts[0] as Record<string, unknown> | undefined) : undefined;
      const accountName = String(account?.name ?? "");
      if (accountName) {
        const locations = await getJson(`https://mybusinessbusinessinformation.googleapis.com/v1/${accountName}/locations?readMask=name,title`, access);
        const location = Array.isArray(locations.locations) ? (locations.locations[0] as Record<string, unknown> | undefined) : undefined;
        if (location?.name) {
          externalId = String(location.name);
          name = String(location.title ?? name);
        }
      }
    } catch {
      /* The account can still be stored. Publishing will say the location is missing. */
    }
  }
  return { handle: handleOf(name), displayName: name, externalId, accessToken: access, refreshToken: String(token.refresh_token ?? ""), scopes: spec.scopes };
}

async function requireAccounts(sql: Sql, userId: string, orgId: string) {
  const rows = await sql<{ role: string; plan: string; suspended: unknown }>`
    select m.role, o.plan, o.suspended from memberships m
    join organizations o on o.id = m.org_id
    where m.org_id = ${orgId} and m.user_id = ${userId} and m.status = 'active'
  `;
  const row = rows[0];
  if (!row || !isRole(row.role) || !can(row.role, "accounts")) throw new Error("Your role cannot connect accounts.");
  if (row.suspended === true || row.suspended === "t" || row.suspended === "true") throw new Error("This workspace is paused.");
  return planById(row.plan);
}

export async function beginConnect(userId: string, orgId: string, provider: string): Promise<Result> {
  const spec = networkById(provider);
  if (!spec) return { ok: false, error: "Unknown network." };
  if (!env(spec.clientIdEnv) || !env(spec.clientSecretEnv)) {
    return { ok: false, error: `Set ${spec.clientIdEnv} and ${spec.clientSecretEnv} on the server, then restart.` };
  }
  const sql = await getSql();
  await requireAccounts(sql, userId, orgId);
  const { verifier, challenge } = pkce();
  const state = randomBytes(24).toString("base64url");
  await sql`delete from oauth_states where created_at < now() - interval '15 minutes'`;
  await sql`
    insert into oauth_states (state, org_id, user_id, provider, code_verifier)
    values (${state}, ${orgId}, ${userId}, ${spec.id}, ${verifier})
  `;
  const request = getRequest();
  return { ok: true, url: authorizeUrl(spec, appOrigin(request), state, challenge) };
}

export async function finishConnect(request: Request, provider: string) {
  const origin = appOrigin(request);
  const url = new URL(request.url);
  const failed = (message: string) => Response.redirect(`${origin}/app/accounts?error=${encodeURIComponent(message)}`, 302);
  const spec = networkById(provider);
  if (!spec) return failed("Unknown network.");
  const denied = url.searchParams.get("error_description") || url.searchParams.get("error");
  if (denied) return failed(denied.slice(0, 180));
  const code = url.searchParams.get("code") ?? "";
  const state = url.searchParams.get("state") ?? "";
  if (!code || !state) return failed("The network did not return a code.");
  // The callback must land in the same signed-in browser that started the
  // connect. Otherwise a link carrying someone else's `state` (or an attacker's
  // own code) could attach an account to the wrong workspace.
  const user = await getSessionUser();
  if (!user) return failed("Sign in, then connect the account again.");
  const sql = await getSql();
  const rows = await sql<{ org_id: string; user_id: string; provider: string; code_verifier: string | null }>`
    delete from oauth_states
    where state = ${state} and provider = ${spec.id} and user_id = ${user.id}
      and created_at > now() - interval '15 minutes'
    returning org_id, user_id, provider, code_verifier
  `;
  const saved = rows[0];
  if (!saved) return failed("This connect link expired. Start again from Accounts.");
  try {
    const profile = await exchange(spec, origin, code, saved.code_verifier ?? "");
    const plan = await requireAccounts(sql, saved.user_id, saved.org_id);
    const existing = await sql<{ id: string }>`
      select id from social_accounts where org_id = ${saved.org_id} and provider = ${spec.id} and handle = ${profile.handle}
    `;
    if (!existing[0]) {
      const count = await sql<{ n: number }>`
        select count(*)::int as n from social_accounts
        where org_id = ${saved.org_id} and status in ('sandbox', 'connected') and is_sample = false
      `;
      if (Number(count[0]?.n ?? 0) >= plan.accounts) return failed(`Connected account limit reached (${plan.accounts}).`);
    }
    if (existing[0]) {
      await sql`
        update social_accounts
        set status = 'connected', display_name = ${profile.displayName}, external_id = ${profile.externalId},
            access_token = ${profile.accessToken}, refresh_token = ${profile.refreshToken}, scopes = ${profile.scopes}
        where id = ${existing[0].id}
      `;
    } else {
      await sql`
        insert into social_accounts (id, org_id, provider, handle, display_name, status, external_id, access_token, refresh_token, scopes)
        values (${crypto.randomUUID()}, ${saved.org_id}, ${spec.id}, ${profile.handle}, ${profile.displayName}, 'connected', ${profile.externalId}, ${profile.accessToken}, ${profile.refreshToken}, ${profile.scopes})
      `;
    }
    await sql`
      insert into audit_logs (id, org_id, user_id, action, entity, entity_id, detail)
      values (${crypto.randomUUID()}, ${saved.org_id}, ${saved.user_id}, 'account.connected', 'account', ${spec.id}, ${`${providerById(spec.id)?.label ?? spec.id} connected as @${profile.handle}.`})
    `;
    return Response.redirect(`${origin}/app/accounts?connected=${spec.id}`, 302);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Connect failed.";
    return failed(message);
  }
}

async function sendText(url: string, token: string, body: unknown, extra: Record<string, string> = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...extra },
    body: JSON.stringify(body),
  });
  const json = await readJson(response);
  if (!response.ok) throw new Error(problem(json, response.status));
  return json as Record<string, unknown>;
}

export async function publishVariant(
  sql: Sql,
  orgId: string,
  variant: { provider: string; caption: string; accountId: string | null },
): Promise<Attempt> {
  const spec = networkById(variant.provider);
  const label = providerById(variant.provider)?.label ?? variant.provider;
  const rows = variant.accountId
    ? await sql<{ id: string; status: string; access_token: string | null; external_id: string | null }>`
        select id, status, access_token, external_id from social_accounts
        where org_id = ${orgId} and id = ${variant.accountId} and status = 'connected'
        limit 1
      `
    : await sql<{ id: string; status: string; access_token: string | null; external_id: string | null }>`
        select id, status, access_token, external_id from social_accounts
        where org_id = ${orgId} and provider = ${variant.provider} and status = 'connected'
        order by created_at desc
        limit 1
      `;
  const account = rows[0];
  if (!spec || !account?.access_token) {
    return { outcome: "not_sent", detail: `${label}: no request was sent. Connect the network on Accounts, or this account is still a sandbox handle. Provider id: none.` };
  }
  if (spec.needsPublicMedia) {
    return { outcome: "not_sent", detail: `${label} is connected, but this post needs a public media file. Images in this workspace stay private, so nothing was sent. Provider id: none.` };
  }
  try {
    const token = account.access_token;
    const text = variant.caption.trim();
    if (!text) return { outcome: "failed", detail: `${label} rejected an empty caption. Nothing was sent.` };
    if (spec.id === "x") {
      const json = await sendText("https://api.x.com/2/tweets", token, { text });
      const data = (json.data ?? {}) as Record<string, unknown>;
      return { outcome: "sent", detail: `${label} accepted the post. Provider id: ${String(data.id ?? "returned")}.` };
    }
    if (spec.id === "facebook") {
      if (!account.external_id) return { outcome: "failed", detail: "Facebook is connected without a Page id. Reconnect and choose a Page." };
      const json = await sendText(`https://graph.facebook.com/v21.0/${account.external_id}/feed`, token, { message: text });
      return { outcome: "sent", detail: `${label} accepted the post. Provider id: ${String(json.id ?? "returned")}.` };
    }
    if (spec.id === "linkedin") {
      if (!account.external_id) return { outcome: "failed", detail: "LinkedIn did not return a member id. Reconnect the account." };
      const json = await sendText("https://api.linkedin.com/rest/posts", token, {
        author: `urn:li:person:${account.external_id}`,
        commentary: text,
        visibility: "PUBLIC",
        distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
        lifecycleState: "PUBLISHED",
      }, { "LinkedIn-Version": "202510", "X-Restli-Protocol-Version": "2.0.0" });
      return { outcome: "sent", detail: `${label} accepted the post. Provider id: ${String(json.id ?? "returned")}.` };
    }
    if (spec.id === "threads") {
      if (!account.external_id) return { outcome: "failed", detail: "Threads did not return a user id. Reconnect the account." };
      const container = await postForm(
        `https://graph.threads.net/v1.0/${account.external_id}/threads`,
        new URLSearchParams({ media_type: "TEXT", text, access_token: token }),
      );
      const creation = String(container.id ?? "");
      if (!creation) return { outcome: "failed", detail: "Threads did not return a draft id." };
      const published = await postForm(
        `https://graph.threads.net/v1.0/${account.external_id}/threads_publish`,
        new URLSearchParams({ creation_id: creation, access_token: token }),
      );
      return { outcome: "sent", detail: `${label} accepted the post. Provider id: ${String(published.id ?? creation)}.` };
    }
    if (spec.id === "google_business") {
      if (!account.external_id?.includes("/locations/")) {
        return { outcome: "failed", detail: "Google Business is connected, but no location was granted. Enable the Business Profile API and reconnect." };
      }
      const json = await sendText(`https://mybusiness.googleapis.com/v4/${account.external_id}/localPosts`, token, { languageCode: "en-US", summary: text.slice(0, 1500), topicType: "STANDARD" });
      return { outcome: "sent", detail: `${label} accepted the post. Provider id: ${String(json.name ?? "returned")}.` };
    }
    return { outcome: "not_sent", detail: `${label} has no publisher yet. Nothing was sent.` };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The network did not answer.";
    const unclear = /timeout|aborted|abort|network|ECONN|fetch failed|socket|ETIMEDOUT/i.test(message);
    if (unclear) {
      return { outcome: "ambiguous", detail: `${label} did not confirm the post. It was not sent again. Check the network before retrying. ${message}` };
    }
    return { outcome: "failed", detail: `${label} rejected the post: ${message}` };
  }
}
