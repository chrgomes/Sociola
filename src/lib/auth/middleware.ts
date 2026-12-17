import { createMiddleware } from "@tanstack/react-start";

/**
 * Auth middleware for server functions: the standard way to get the caller's
 * verified user id. The session cookie is same-origin and rides along
 * automatically.
 *
 *   export const listPosts = createServerFn({ method: "GET" })
 *     .middleware([authMiddleware])
 *     .handler(async ({ context }) => {
 *       const sql = await getSql();
 *       return sql`select * from posts where user_id = ${context.userId}`;
 *     });
 *
 * Signed out -> throws `UnauthorizedError` (see `verify.server.ts`). Use it on
 * every server function that touches per-user data, and scope every query by
 * `context.userId`.
 */
export const authMiddleware = createMiddleware({ type: "function" }).server(async ({ next }) => {
  // Only import `*.server` modules here, so server-only code never reaches the
  // browser bundle.
  const { assertSameSiteRequest } = await import("./isolation.server");
  const { requireUserId } = await import("./verify.server");
  // Reject scripted cross-site requests before touching per-user data.
  assertSameSiteRequest();
  const userId = await requireUserId();
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const suspended = await sql<{ suspended: unknown }>`select suspended from login_status where user_id = ${userId}`;
  const blocked = suspended[0]?.suspended === true || suspended[0]?.suspended === 1 || suspended[0]?.suspended === "t" || suspended[0]?.suspended === "true";
  if (blocked) throw new Error("This login is suspended.");
  return next({ context: { userId } });
});
