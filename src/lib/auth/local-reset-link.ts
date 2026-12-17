import { createServerFn } from "@tanstack/react-start";
import { localResetAllowed, readOtp, readResetLink } from "./local-reset";

export const localResetLink = createServerFn({ method: "POST" })
  .validator((input: { email?: string }) => ({ email: String(input?.email ?? "").slice(0, 200) }))
  .handler(async ({ data }) => {
    return { local: localResetAllowed(), url: readResetLink(data.email) };
  });

export const localOtp = createServerFn({ method: "POST" })
  .validator((input: { email?: string; purpose?: string }) => ({
    email: String(input?.email ?? "").slice(0, 200),
    purpose: input?.purpose === "forget-password" ? "forget-password" : input?.purpose === "sign-in" ? "sign-in" : "email-verification",
  }))
  .handler(async ({ data }) => {
    return { local: localResetAllowed(), code: readOtp(data.email, data.purpose) };
  });
