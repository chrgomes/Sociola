/**
 * Email and password sign-in for Better Auth.
 *
 * An email must be proven with a code before the account can sign in. New
 * accounts are created through the sign-in-by-code endpoint, and the password is
 * set only after that proof (see `set-password.ts`), so nobody can pre-register
 * someone else's address with a password of their choosing.
 */
import { isLocalDev } from "@/lib/local-dev";
import { rememberResetLink } from "./local-reset";

export const emailAndPasswordConfig = {
  enabled: true as const,
  requireEmailVerification: true,
  // A reset ends every existing session for the account.
  revokeSessionsOnPasswordReset: true,
  sendResetPassword: async ({ user, url }: { user: { email: string }; url: string }) => {
    if (isLocalDev()) {
      rememberResetLink(user.email, url);
      return;
    }
    const { sendResetLinkMail } = await import("./mail.server");
    const sent = await sendResetLinkMail({ to: user.email, url });
    if (!sent.sent) throw new Error(sent.error);
  },
};
