import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "./middleware";
import { passwordProblem } from "./password-policy";

/**
 * Set the password for a signed-in account that has none yet: a new account
 * just created by an email code, or an account whose unproven password was
 * dropped when its email was proven. An account that already has a password
 * keeps it; change it from Settings instead.
 */
export const setInitialPassword = createServerFn({ method: "POST" })
  .validator((input: { password?: string; name?: string }) => ({
    password: typeof input?.password === "string" ? input.password.slice(0, 200) : "",
    name: typeof input?.name === "string" ? input.name.trim().slice(0, 80) : "",
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<{ ok: true; alreadySet: boolean } | { ok: false; error: string }> => {
    const problem = passwordProblem(data.password);
    if (problem) return { ok: false, error: problem };
    const { getRequest } = await import("@tanstack/react-start/server");
    const { auth } = await import("./server");
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const existing = await sql<{ id: string }>`
      select id from "account" where "userId" = ${context.userId} and "providerId" = 'credential' and password is not null
    `;
    if (existing[0]) return { ok: true, alreadySet: true };
    await auth.api.setPassword({ body: { newPassword: data.password }, headers: getRequest().headers });
    if (data.name) {
      await sql`update "user" set name = ${data.name}, "updatedAt" = now() where id = ${context.userId} and (name is null or name = '')`;
    }
    return { ok: true, alreadySet: false };
  });
