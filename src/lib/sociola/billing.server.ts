import { getSql, type Sql } from "@/lib/db";
import { isPlanId } from "@/lib/sociola/domain";
import { checkoutDecision } from "../../../scripts/billing-decision.mjs";

type Result = { ok: true; url?: string } | { ok: false; error: string };

function env(name: string) {
  return process.env[name]?.trim() ?? "";
}

function origin() {
  return (env("APP_URL") || "http://localhost:8080").replace(/\/$/, "");
}

function paypalBase() {
  return env("PAYPAL_ENV") === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
}

function fail(message: string): never {
  throw new Error(message);
}

async function ownerOrg(sql: Sql, userId: string, orgId: string) {
  const rows = await sql<{ role: string }>`
    select role from memberships
    where org_id = ${orgId} and user_id = ${userId} and status = 'active'
  `;
  if (rows[0]?.role !== "owner") fail("Only an owner can change billing.");
}

function stripeReady() {
  return Boolean(env("STRIPE_SECRET_KEY") && env("STRIPE_PRICE_STUDIO") && env("STRIPE_PRICE_AGENCY"));
}

function paypalReady() {
  return Boolean(env("PAYPAL_CLIENT_ID") && env("PAYPAL_CLIENT_SECRET") && env("PAYPAL_PLAN_STUDIO") && env("PAYPAL_PLAN_AGENCY"));
}

/** Paid plans and the settings that hold their Stripe price and PayPal plan ids. */
const PAID_PLANS = ["influencer", "studio", "agency"] as const;

function priceFor(plan: string) {
  return env(`STRIPE_PRICE_${plan.toUpperCase()}`);
}

function paypalPlanFor(plan: string) {
  return env(`PAYPAL_PLAN_${plan.toUpperCase()}`);
}

function planFromStripePrice(price: string) {
  if (!price) return "";
  return PAID_PLANS.find((plan) => priceFor(plan) === price) ?? "";
}

async function note(sql: Sql, orgId: string, action: string, detail: string) {
  await sql`
    insert into audit_logs (id, org_id, user_id, action, entity, entity_id, detail)
    values (${crypto.randomUUID()}, ${orgId}, 'billing', ${action}, 'organization', ${orgId}, ${detail.slice(0, 500)})
  `;
}

async function saveBilling(sql: Sql, orgId: string, provider: string, status: string, customer: string, subscription: string, plan: string) {
  const current = await sql<{ billing_provider: string; billing_status: string }>`
    select billing_provider, billing_status from organizations where id = ${orgId}
  `;
  const row = current[0];
  if (!row) return;
  if (provider === "paypal" && row.billing_provider === "stripe" && row.billing_status === "active") {
    await note(sql, orgId, "billing.ignored", "PayPal event ignored because Stripe is active.");
    return;
  }
  const nextPlan = isPlanId(plan) ? plan : "";
  if (nextPlan) {
    await sql`
      update organizations
      set plan = ${nextPlan}, billing_provider = ${provider}, billing_status = ${status},
          billing_customer = ${customer}, billing_subscription = ${subscription}
      where id = ${orgId}
    `;
  } else {
    await sql`
      update organizations
      set billing_provider = ${provider}, billing_status = ${status},
          billing_customer = ${customer}, billing_subscription = ${subscription}
      where id = ${orgId}
    `;
  }
  await note(sql, orgId, "billing.updated", `${provider} ${status} ${nextPlan || "plan unchanged"}`);
}

export async function readBillingState(userId: string, orgId: string) {
  const sql = await getSql();
  await ownerOrg(sql, userId, orgId);
  const rows = await sql<{ plan: string; billing_provider: string; billing_status: string }>`
    select plan, billing_provider, billing_status from organizations where id = ${orgId}
  `;
  const row = rows[0];
  if (!row) fail("That workspace does not exist.");
  return {
    plan: row.plan,
    provider: row.billing_provider,
    status: row.billing_status,
    stripeReady: stripeReady(),
    paypalReady: paypalReady(),
  };
}

export async function beginCheckout(userId: string, orgId: string, plan: string, provider: string): Promise<Result> {
  const sql = await getSql();
  await ownerOrg(sql, userId, orgId);
  const rows = await sql<{ billing_provider: string; billing_status: string }>`
    select billing_provider, billing_status from organizations where id = ${orgId}
  `;
  const row = rows[0];
  if (!row) return { ok: false, error: "That workspace does not exist." };
  const decision = checkoutDecision({
    provider,
    currentProvider: row.billing_provider,
    currentStatus: row.billing_status,
    plan,
  });
  if (!decision.ok) return decision;
  const back = `${origin()}/app/billing`;
  if (provider === "stripe") {
    if (!stripeReady()) return { ok: false, error: "Stripe is not configured. Set STRIPE_SECRET_KEY, STRIPE_PRICE_STUDIO, and STRIPE_PRICE_AGENCY." };
    if (!priceFor(plan)) return { ok: false, error: `Stripe has no price for this plan. Set STRIPE_PRICE_${plan.toUpperCase()}.` };
    const body = new URLSearchParams();
    body.set("mode", "subscription");
    body.set("success_url", `${back}?billing=return`);
    body.set("cancel_url", `${back}?billing=cancel`);
    body.set("client_reference_id", orgId);
    body.set("metadata[orgId]", orgId);
    body.set("metadata[plan]", plan);
    body.set("subscription_data[metadata][orgId]", orgId);
    body.set("subscription_data[metadata][plan]", plan);
    body.set("line_items[0][price]", priceFor(plan));
    body.set("line_items[0][quantity]", "1");
    const response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: { authorization: `Bearer ${env("STRIPE_SECRET_KEY")}`, "content-type": "application/x-www-form-urlencoded" },
      body,
    });
    const json = (await response.json()) as { url?: string; error?: { message?: string } };
    if (!response.ok || !json.url) return { ok: false, error: json.error?.message || "Stripe did not open a checkout." };
    return { ok: true, url: json.url };
  }
  if (!paypalReady()) return { ok: false, error: "PayPal is not configured. Set PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, PAYPAL_PLAN_STUDIO, and PAYPAL_PLAN_AGENCY." };
  if (!paypalPlanFor(plan)) return { ok: false, error: `PayPal has no plan for this tier. Set PAYPAL_PLAN_${plan.toUpperCase()}.` };
  const token = await paypalToken();
  const response = await fetch(`${paypalBase()}/v1/billing/subscriptions`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      plan_id: paypalPlanFor(plan),
      custom_id: `${orgId}:${plan}`,
      application_context: { brand_name: "Sociola", user_action: "SUBSCRIBE_NOW", return_url: `${back}?billing=return`, cancel_url: `${back}?billing=cancel` },
    }),
  });
  const json = (await response.json()) as { links?: { rel: string; href: string }[]; message?: string };
  const approve = json.links?.find((link) => link.rel === "approve")?.href;
  if (!response.ok || !approve) return { ok: false, error: json.message || "PayPal did not open a checkout." };
  return { ok: true, url: approve };
}

export async function recordPayment(sql: Sql, input: { provider: string; ref: string; orgId: string; amountCents: number; currency: string }) {
  const ref = input.ref.trim();
  const cents = Math.round(input.amountCents);
  if (!ref || cents <= 0) return;
  await sql`
    insert into provider_payments (id, provider, provider_ref, org_id, amount_cents, currency)
    values (${crypto.randomUUID()}, ${input.provider}, ${ref}, ${input.orgId || null}, ${cents}, ${input.currency.toLowerCase().slice(0, 8) || "usd"})
    on conflict (provider_ref) do nothing
  `;
}

export async function stripeCollected(sinceSec: number) {
  const key = env("STRIPE_SECRET_KEY");
  if (!key) return { ok: false as const, error: "Stripe key is not set." };
  let after = "";
  let cents = 0;
  let count = 0;
  const other: string[] = [];
  for (let page = 0; page < 5; page += 1) {
    const url = new URL("https://api.stripe.com/v1/charges");
    url.searchParams.set("limit", "100");
    url.searchParams.set("created[gte]", String(sinceSec));
    if (after) url.searchParams.set("starting_after", after);
    const response = await fetch(url, { headers: { authorization: `Bearer ${key}` } });
    const json = (await response.json()) as { data?: { id: string; status?: string; currency?: string; amount?: number; amount_refunded?: number }[]; has_more?: boolean; error?: { message?: string } };
    if (!response.ok) return { ok: false as const, error: json.error?.message || `Stripe charges failed (${response.status}).` };
    const rows = json.data ?? [];
    for (const charge of rows) {
      if (charge.status !== "succeeded") continue;
      const net = Math.max(0, Number(charge.amount ?? 0) - Number(charge.amount_refunded ?? 0));
      if ((charge.currency || "usd") !== "usd") {
        if (!other.includes(charge.currency || "")) other.push(charge.currency || "");
        continue;
      }
      cents += net;
      count += 1;
    }
    if (!json.has_more || !rows.length) break;
    after = rows[rows.length - 1].id;
  }
  return { ok: true as const, cents, count, other };
}

export async function paypalCollected(start: string, end: string) {
  if (!paypalReady()) return { ok: false as const, error: "PayPal is not configured." };
  const token = await paypalToken();
  const url = new URL(`${paypalBase()}/v1/reporting/transactions`);
  url.searchParams.set("start_date", start);
  url.searchParams.set("end_date", end);
  url.searchParams.set("fields", "transaction_info");
  url.searchParams.set("page_size", "100");
  const response = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  const json = (await response.json()) as {
    transaction_details?: { transaction_info?: { transaction_status?: string; transaction_amount?: { currency_code?: string; value?: string } } }[];
    message?: string;
  };
  if (!response.ok) return { ok: false as const, error: json.message || `PayPal reporting failed (${response.status}).` };
  let cents = 0;
  let count = 0;
  const other: string[] = [];
  for (const row of json.transaction_details ?? []) {
    const info = row.transaction_info;
    if (info?.transaction_status && info.transaction_status !== "S") continue;
    const currency = (info?.transaction_amount?.currency_code || "USD").toLowerCase();
    const value = Number(info?.transaction_amount?.value ?? 0);
    if (!Number.isFinite(value) || value <= 0) continue;
    if (currency !== "usd") {
      if (!other.includes(currency)) other.push(currency);
      continue;
    }
    cents += Math.round(value * 100);
    count += 1;
  }
  return { ok: true as const, cents, count, other };
}

async function paypalToken() {
  const basic = Buffer.from(`${env("PAYPAL_CLIENT_ID")}:${env("PAYPAL_CLIENT_SECRET")}`).toString("base64");
  const response = await fetch(`${paypalBase()}/v1/oauth2/token`, {
    method: "POST",
    headers: { authorization: `Basic ${basic}`, "content-type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
  });
  const json = (await response.json()) as { access_token?: string };
  if (!response.ok || !json.access_token) throw new Error("PayPal did not issue a token.");
  return json.access_token;
}

export async function handleStripeWebhook(request: Request) {
  const payload = await request.text();
  const secret = env("STRIPE_WEBHOOK_SECRET");
  if (!secret) return Response.json({ error: "Stripe webhook secret is not set." }, { status: 503 });
  const checked = await checkStripeSignature(payload, request.headers.get("stripe-signature") ?? "", secret);
  if (checked) return Response.json({ error: checked }, { status: 400 });
  const event = JSON.parse(payload) as { type?: string; data?: { object?: Record<string, unknown> } };
  const object = event.data?.object ?? {};
  const sql = await getSql();
  if (event.type === "checkout.session.completed") {
    const orgId = String(object.client_reference_id ?? (object.metadata as { orgId?: string } | undefined)?.orgId ?? "");
    const plan = String((object.metadata as { plan?: string } | undefined)?.plan ?? "");
    const paid = object.payment_status === "paid" || object.payment_status === "no_payment_required";
    if (orgId && paid && object.mode === "payment") {
      await saveBilling(sql, orgId, "stripe", "active", String(object.customer ?? ""), String(object.subscription ?? ""), plan);
      await recordPayment(sql, { provider: "stripe", ref: String(object.id ?? ""), orgId, amountCents: Number(object.amount_total ?? 0), currency: String(object.currency ?? "usd") });
    } else if (orgId && paid) {
      await saveBilling(sql, orgId, "stripe", "active", String(object.customer ?? ""), String(object.subscription ?? ""), plan);
    }
  }
  if (event.type === "invoice.paid") {
    // An invoice's own metadata is usually `{}`. The workspace id lives on the
    // subscription: under `parent.subscription_details` on current API
    // versions, `subscription_details` on older ones. Fall back to the stored
    // subscription or customer id.
    const parent = object.parent as { subscription_details?: { metadata?: unknown; subscription?: unknown } } | undefined;
    const details = (parent?.subscription_details ?? object.subscription_details) as { metadata?: unknown; subscription?: unknown } | undefined;
    const subscription = text(details?.subscription) || text(object.subscription);
    const orgId = orgIdIn(object.metadata) || orgIdIn(details?.metadata)
      || await orgBySubscription(sql, subscription)
      || await orgByCustomer(sql, text(object.customer));
    if (!orgId) console.warn(JSON.stringify({ event: "stripe.invoice_unmatched", invoice: text(object.id) }));
    await recordPayment(sql, { provider: "stripe", ref: String(object.id ?? ""), orgId, amountCents: Number(object.amount_paid ?? 0), currency: String(object.currency ?? "usd") });
  }
  if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
    const metadata = (object.metadata ?? {}) as { orgId?: string; plan?: string };
    const items = object.items as { data?: { price?: { id?: string } }[] } | undefined;
    const price = items?.data?.[0]?.price?.id ?? "";
    const orgId = metadata.orgId || await orgBySubscription(sql, String(object.id ?? ""));
    const status = event.type === "customer.subscription.deleted" ? "canceled" : String(object.status ?? "");
    const plan = status === "active" || status === "trialing" ? planFromStripePrice(price) || metadata.plan || "" : status === "canceled" ? "trial" : "";
    if (orgId) await saveBilling(sql, orgId, "stripe", status, String(object.customer ?? ""), String(object.id ?? ""), plan);
  }
  return Response.json({ received: true });
}

/** Stripe rejects events older than this; so do we, to stop replays. */
const STRIPE_TOLERANCE_SECONDS = 300;

/** `null` when the `stripe-signature` header is valid for this payload, else the reason. */
async function checkStripeSignature(payload: string, header: string, secret: string, now = Date.now()): Promise<string | null> {
  let timestamp = "";
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const at = part.indexOf("=");
    if (at < 0) continue;
    const key = part.slice(0, at).trim();
    const value = part.slice(at + 1).trim();
    if (key === "t") timestamp = value;
    if (key === "v1" && value) signatures.push(value); // several during secret rotation
  }
  if (!/^\d+$/.test(timestamp) || !signatures.length) return "Missing Stripe signature.";
  if (Math.abs(now / 1000 - Number(timestamp)) > STRIPE_TOLERANCE_SECONDS) return "Stripe signature is too old.";
  const { createHmac, timingSafeEqual } = await import("node:crypto");
  const expected = Buffer.from(createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex"));
  const match = signatures.some((signature) => {
    const given = Buffer.from(signature);
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
  return match ? null : "Invalid Stripe signature.";
}

function text(value: unknown) {
  return typeof value === "string" ? value : "";
}

function orgIdIn(metadata: unknown) {
  return metadata && typeof metadata === "object" ? text((metadata as { orgId?: unknown }).orgId) : "";
}

async function orgByCustomer(sql: Sql, customer: string) {
  if (!customer) return "";
  const rows = await sql<{ id: string }>`select id from organizations where billing_customer = ${customer} limit 1`;
  return rows[0]?.id ?? "";
}

async function orgBySubscription(sql: Sql, subscription: string) {
  if (!subscription) return "";
  const rows = await sql<{ id: string }>`select id from organizations where billing_subscription = ${subscription} limit 1`;
  return rows[0]?.id ?? "";
}

export async function handlePayPalWebhook(request: Request) {
  const payload = await request.text();
  const webhookId = env("PAYPAL_WEBHOOK_ID");
  if (!webhookId) return Response.json({ error: "PayPal webhook id is not set." }, { status: 503 });
  const token = await paypalToken();
  const verify = await fetch(`${paypalBase()}/v1/notifications/verify-webhook-signature`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      auth_algo: request.headers.get("paypal-auth-algo"),
      cert_url: request.headers.get("paypal-cert-url"),
      transmission_id: request.headers.get("paypal-transmission-id"),
      transmission_sig: request.headers.get("paypal-transmission-sig"),
      transmission_time: request.headers.get("paypal-transmission-time"),
      webhook_id: webhookId,
      webhook_event: JSON.parse(payload),
    }),
  });
  const verified = (await verify.json()) as { verification_status?: string };
  if (verified.verification_status !== "SUCCESS") return Response.json({ error: "Invalid PayPal signature." }, { status: 400 });
  const event = JSON.parse(payload) as { event_type?: string; resource?: { custom_id?: string; id?: string; status?: string; amount?: { total?: string; currency?: string } } };
  const custom = event.resource?.custom_id ?? "";
  const [orgId, plan] = custom.split(":");
  const sql = await getSql();
  if (event.event_type === "PAYMENT.SALE.COMPLETED") {
    const total = Number(event.resource?.amount?.total ?? 0);
    await recordPayment(sql, {
      provider: "paypal",
      ref: event.resource?.id ?? "",
      orgId,
      amountCents: Number.isFinite(total) ? Math.round(total * 100) : 0,
      currency: event.resource?.amount?.currency ?? "usd",
    });
    return Response.json({ received: true });
  }
  if (!orgId) return Response.json({ received: true });
  if (event.event_type === "BILLING.SUBSCRIPTION.ACTIVATED") {
    await saveBilling(sql, orgId, "paypal", "active", "", event.resource?.id ?? "", plan || "");
  }
  if (event.event_type === "BILLING.SUBSCRIPTION.CANCELLED" || event.event_type === "BILLING.SUBSCRIPTION.EXPIRED" || event.event_type === "BILLING.SUBSCRIPTION.SUSPENDED") {
    await saveBilling(sql, orgId, "paypal", event.resource?.status?.toLowerCase() || "canceled", "", event.resource?.id ?? "", "trial");
  }
  return Response.json({ received: true });
}
