import { createFileRoute } from "@tanstack/react-router";
import { auth } from "@/lib/auth/server";
import { passwordProblem } from "@/lib/auth/password-policy";

function setsPassword(pathname: string) {
  return pathname.endsWith("/sign-up/email") || pathname.endsWith("/reset-password") || pathname.endsWith("/email-otp/reset-password") || pathname.endsWith("/change-password");
}

function changedPassword(pathname: string) {
  return pathname.endsWith("/change-password") || pathname.endsWith("/reset-password") || pathname.endsWith("/email-otp/reset-password");
}

export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: ({ request }) => auth.handler(request),
      POST: async ({ request }) => {
        const path = new URL(request.url).pathname;
        const copy = request.clone();
        const body = await copy.json().catch(() => null) as { email?: unknown; password?: unknown; newPassword?: unknown } | null;
        if (setsPassword(path)) {
          const password = typeof body?.newPassword === "string" ? body.newPassword : typeof body?.password === "string" ? body.password : "";
          const problem = passwordProblem(password);
          if (problem) return Response.json({ message: problem }, { status: 400 });
        }
        const response = await auth.handler(request);
        if (response.ok && changedPassword(path)) {
          let email = typeof body?.email === "string" ? body.email : "";
          if (!email) {
            const payload = await response.clone().json().catch(() => null) as { user?: { email?: string } } | null;
            email = payload?.user?.email ?? "";
          }
          if (email) {
            try {
              const { sendPasswordChangedMail } = await import("@/lib/auth/mail.server");
              await sendPasswordChangedMail({ to: email });
            } catch {
              /* The password is already saved. */
            }
          }
        }
        return response;
      },
    },
  },
});