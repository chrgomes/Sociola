import { getRequest } from "@tanstack/react-start/server";
import { isBlockedSeededLogin } from "@/lib/local-dev";
import { auth } from "./server";

/**
 * Server-side session resolution (server-only).
 *
 * The session cookie is same-origin, so it arrives with every server function
 * and SSR request. Resolve the user from it with `auth.api.getSession`. Never
 * trust a client-supplied user id, only the result of this verification.
 */

/**
 * Thrown by `requireUserId` when the caller has no valid session. Carries
 * `status: 401`; the message is a stable contract: match
 * `err.message === "Unauthorized"` client-side to send the visitor to sign-in.
 */
export class UnauthorizedError extends Error {
  readonly status = 401;
  constructor() {
    super("Unauthorized");
    this.name = "UnauthorizedError";
  }
}

export type VerifiedUser = { id: string; email: string | null };

/** The signed-in user for the current request, or `null` when signed out. */
export async function getSessionUser(): Promise<VerifiedUser | null> {
  const request = getRequest();
  if (!request) return null;
  const session = await auth.api.getSession({ headers: request.headers });
  // An account counts as signed in only once its email has been proven. This
  // also ends sessions opened before verification was required.
  if (!session?.user || !session.user.emailVerified) return null;
  // Seeded demo logins have published passwords; a deployed app never accepts them.
  if (isBlockedSeededLogin(session.user.email)) return null;
  return { id: session.user.id, email: session.user.email ?? null };
}

/**
 * The current user id for a server function, or throw `UnauthorizedError`.
 * Prefer `authMiddleware` (`./middleware`), which calls this for you.
 */
export async function requireUserId(): Promise<string> {
  const user = await getSessionUser();
  if (!user) throw new UnauthorizedError();
  return user.id;
}
