import { emailOTP } from "better-auth/plugins";
import { isLocalDev } from "@/lib/local-dev";
import { rememberOtp } from "./local-reset";

export const emailOtpPlugin = emailOTP({
  otpLength: 6,
  expiresIn: 300,
  allowedAttempts: 5,
  storeOTP: "hashed",
  async sendVerificationOTP({ email, otp, type }) {
    // Local development shows the code on screen; a deployed app emails it.
    if (isLocalDev()) {
      rememberOtp(email, type, otp);
      return;
    }
    const { sendCodeMail } = await import("./mail.server");
    const sent = await sendCodeMail({ to: email, code: otp, purpose: type });
    if (!sent.sent) throw new Error(sent.error);
  },
});
