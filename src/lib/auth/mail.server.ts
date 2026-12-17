import nodemailer from "nodemailer";

export function mailConfigured() {
  return Boolean(process.env.SMTP_HOST?.trim() && process.env.SMTP_FROM?.trim());
}

async function deliver(input: { to: string; subject: string; text: string }) {
  if (!mailConfigured()) return { sent: false as const, error: "Email is not connected. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM." };
  const port = Number(process.env.SMTP_PORT || 587);
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: process.env.SMTP_SECURE === "true" || port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" } : undefined,
  });
  await transporter.sendMail({ from: process.env.SMTP_FROM, to: input.to, subject: input.subject, text: input.text });
  return { sent: true as const };
}

export async function sendInviteMail(input: { to: string; workspace: string; role: string; inviter: string; signUpUrl: string; signInUrl: string }) {
  return deliver({
    to: input.to,
    subject: `${input.inviter} invited you to ${input.workspace} on Sociola`,
    text: [
      `${input.inviter} invited you to join ${input.workspace} on Sociola as ${input.role}.`,
      "",
      `New to Sociola? Create an account with this email address: ${input.signUpUrl}`,
      `Already have an account? Sign in: ${input.signInUrl}`,
      "",
      "You join the workspace once you sign in with this address. If you did not expect this, ignore this email.",
    ].join("\n"),
  });
}

export async function sendPasswordChangedMail(input: { to: string }) {
  return deliver({
    to: input.to,
    subject: "Your Sociola password was changed",
    text: [
      "Your Sociola password was changed.",
      "",
      "If you did this, no further action is needed.",
      "If you did not change it, sign in and choose a new password, or ask a workspace admin for help.",
    ].join("\n"),
  });
}

export async function sendJoinedMail(input: { to: string; workspace: string; name: string; email: string; role: string }) {
  return deliver({
    to: input.to,
    subject: `${input.name} joined ${input.workspace}`,
    text: [
      `${input.name} (${input.email}) joined ${input.workspace} as ${input.role}.`,
      "",
      "Review the Team page if you did not expect this person.",
    ].join("\n"),
  });
}

const CODE_PURPOSE: Record<string, string> = {
  "sign-in": "finish signing in to Sociola",
  "email-verification": "confirm your email for Sociola",
  "forget-password": "reset your Sociola password",
};

export async function sendCodeMail(input: { to: string; code: string; purpose: string }) {
  return deliver({
    to: input.to,
    subject: `Your Sociola code: ${input.code}`,
    text: [
      `Use this code to ${CODE_PURPOSE[input.purpose] ?? "continue on Sociola"}: ${input.code}`,
      "",
      "It expires in 5 minutes. If you did not ask for it, you can ignore this email.",
    ].join("\n"),
  });
}

export async function sendResetLinkMail(input: { to: string; url: string }) {
  return deliver({
    to: input.to,
    subject: "Reset your Sociola password",
    text: [
      "Open this link to choose a new Sociola password:",
      input.url,
      "",
      "If you did not ask for it, you can ignore this email.",
    ].join("\n"),
  });
}
