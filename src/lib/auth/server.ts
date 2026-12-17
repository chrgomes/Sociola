/**
 * Better Auth for Sociola (server-only).
 *
 * Sign-in is email and password. An email must be proven with a code before it
 * can sign in (`./email-password`, `./email-otp`). Sessions live in the same database as app
 * data: Postgres when `DATABASE_URL` is set, otherwise the in-memory PGLite
 * database used for local development.
 *
 * Production needs `BETTER_AUTH_URL` (the public origin, e.g.
 * `https://app.example.com`) and `BETTER_AUTH_SECRET`. On Vercel the origin
 * falls back to the project's production URL when `BETTER_AUTH_URL` is unset.
 *
 * NEVER import this from client code: it pulls in `pg` and server-only Better
 * Auth internals. The client uses `@/lib/auth/client`; server functions get a
 * verified user id via `@/lib/auth/middleware`.
 */
import { betterAuth } from "better-auth";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { randomBytes } from "node:crypto";
import { Pool } from "pg";
import { ensureDbReady, getPglite } from "../db";
import { emailOtpPlugin } from "./email-otp";
import { emailAndPasswordConfig } from "./email-password";
import { pgliteDialect } from "./pglite-dialect";

// Start the database bootstrap as soon as the auth module loads.
void ensureDbReady().catch(() => undefined); // logged in ../db; retried on first query

/** Read an env var, treating empty/whitespace as unset. */
const env = (key: string): string | undefined => {
  const value = process.env[key]?.trim();
  return value ? value : undefined;
};

const isProduction = process.env.NODE_ENV === "production";

function ipAddressHeaders(): string[] | undefined {
  const listed = env("AUTH_IP_HEADERS")?.split(",").map((item) => item.trim().toLowerCase()).filter(Boolean);
  if (listed?.length) return listed;
  if (process.env.VERCEL) return ["x-vercel-forwarded-for", "x-real-ip"];
  return undefined; // Better Auth's default: a single-value x-forwarded-for
}

// Sign-up, unverified sign-in, password reset and invites all send email.
if (isProduction && !(env("SMTP_HOST") && env("SMTP_FROM"))) {
  console.error("[auth] SMTP_HOST and SMTP_FROM are not set: sign-up codes, password resets and invites cannot be emailed.");
}

/**
 * Local development secret. It is kept on `globalThis` so a hot reload of this
 * module does not invalidate sessions stored in the in-memory database.
 */
const globalAuthRef = globalThis as typeof globalThis & {
  __sociolaDevAuthSecret__?: string;
};
function devAuthSecret(): string {
  globalAuthRef.__sociolaDevAuthSecret__ ??= randomBytes(32).toString("hex");
  return globalAuthRef.__sociolaDevAuthSecret__;
}

const configuredSecret = env("BETTER_AUTH_SECRET");
if (isProduction && !configuredSecret) {
  console.error(
    "[auth] BETTER_AUTH_SECRET is not set. Sessions will not survive a restart. Set it in the deployment environment.",
  );
}

// Browsers may send any of these as the Origin for the local dev server.
const LOCAL_DEV_ORIGINS: string[] = [
  "http://localhost:8080",
  "http://127.0.0.1:8080",
  "http://[::1]:8080",
];

const vercelProductionHost = env("VERCEL_PROJECT_PRODUCTION_URL");
const explicitBaseURL =
  env("BETTER_AUTH_URL") ?? (vercelProductionHost ? `https://${vercelProductionHost}` : undefined);

// With no fixed URL (local development), Better Auth derives the origin from
// each request, limited to loopback hosts.
const baseURL = explicitBaseURL ?? {
  allowedHosts: ["localhost", "127.0.0.1", "[::1]", "localhost:8080", "127.0.0.1:8080", "[::1]:8080"],
  protocol: "http" as const,
  fallback: "http://localhost:8080",
};

// Origins accepted on credentialed POSTs (sign-up, sign-in, …). A missing entry
// surfaces as FORBIDDEN "Invalid origin".
const trustedOrigins: string[] = explicitBaseURL
  ? [explicitBaseURL, ...(isProduction ? [] : LOCAL_DEV_ORIGINS)]
  : LOCAL_DEV_ORIGINS;

const databaseUrl = env("DATABASE_URL");

// Real Postgres when `DATABASE_URL` is set, else the embedded PGLite database
// through a Kysely dialect, so auth and app data share one database.
const database = databaseUrl
  ? new Pool({ connectionString: databaseUrl })
  : { dialect: pgliteDialect(() => getPglite()), type: "postgres" as const };

export const auth = betterAuth({
  baseURL,
  secret: configuredSecret ?? devAuthSecret(),
  database,
  trustedOrigins,

  session: { cookieCache: { enabled: false } },

  emailAndPassword: emailAndPasswordConfig,

  // `__Host-` cookies: Secure, Path=/, no Domain, so no other site on a shared
  // parent domain can set a cookie this app would accept. Browsers allow Secure
  // cookies on http://localhost, so local development still works.
  advanced: {
    // Rate limits are kept per client IP. Read it only from headers the host
    // sets itself (a client could forge any other): Vercel's edge overwrites
    // these two. Behind another proxy, list its header in AUTH_IP_HEADERS.
    ipAddress: { ipAddressHeaders: ipAddressHeaders() },
    useSecureCookies: false,
    defaultCookieAttributes: { secure: true, sameSite: "lax", path: "/" },
    cookies: {
      session_token: { name: "__Host-sociola.session_token" },
      session_data: { name: "__Host-sociola.session_data" },
      account_data: { name: "__Host-sociola.account_data" },
      dont_remember: { name: "__Host-sociola.dont_remember" },
    },
  },

  plugins: [
    emailOtpPlugin,
    // Bridges Better Auth's Set-Cookie into TanStack Start responses. Must be last.
    tanstackStartCookies(),
  ],
});
