/**
 * Local email/password sign-in (this app's Better Auth DB — not the broker).
 *
 * Off by default. To enable: set `emailAndPasswordEnabled` to `true` below,
 * then build sign-up / sign-in forms with `authClient.signUp.email` /
 * `authClient.signIn.email` from `@/lib/auth/client` (see the auth skill).
 *
 * Do NOT edit `server.ts` for this — that file is frozen pre-wired config.
 */
import { rememberResetLink } from "./local-reset";

export const emailAndPasswordEnabled = true;

export const emailAndPasswordConfig = emailAndPasswordEnabled
  ? {
      enabled: true as const,
      sendResetPassword: async ({ user, url }: { user: { email: string }; url: string }) => {
        rememberResetLink(user.email, url);
      },
    }
  : null;
