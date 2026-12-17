import { emailOTPClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

/**
 * Better Auth client for the browser. Talks to this app's own Better Auth at
 * same-origin `/api/auth/*`; the session is an HttpOnly cookie.
 *
 * To sign out call `signOut()` below, which also clears the idle timer and
 * leaves the page.
 */
export const authClient = createAuthClient({
  plugins: [emailOTPClient()],
});

/**
 * Sign out, then go to `redirectTo`.
 *
 * Rejects when the server does not confirm: the session is an HttpOnly cookie
 * only the server can clear, so redirecting anyway would report a sign-out that
 * did not happen. Callers should catch and let the visitor retry.
 */
export async function signOut(redirectTo = "/login"): Promise<void> {
  try {
    sessionStorage.removeItem("sociola-last-active");
  } catch {
    /* storage unavailable */
  }
  const { error } = await authClient.signOut();
  if (error) throw new Error(error.message ?? "Sign-out failed");
  window.location.href = redirectTo;
}
