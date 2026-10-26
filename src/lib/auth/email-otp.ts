import { emailOTP } from "better-auth/plugins";
import { rememberOtp } from "./local-reset";

export const emailOtpPlugin = emailOTP({
  otpLength: 6,
  expiresIn: 300,
  allowedAttempts: 5,
  storeOTP: "hashed",
  async sendVerificationOTP({ email, otp, type }) {
    if (type === "email-verification" || type === "forget-password") rememberOtp(email, type, otp);
  },
});
