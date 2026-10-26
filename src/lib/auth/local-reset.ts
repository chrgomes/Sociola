const links = new Map<string, { url: string; at: number }>();

function key(email: string) {
  return email.trim().toLowerCase();
}

/** True only for a local dev process. A public deploy must not reveal reset links. */
export function localResetAllowed() {
  return process.env.NODE_ENV !== "production" && !process.env.VERCEL;
}

export function rememberResetLink(email: string, url: string) {
  if (!localResetAllowed()) return;
  links.set(key(email), { url, at: Date.now() });
}

const codes = new Map<string, { otp: string; at: number }>();

function otpKey(email: string, purpose: string) {
  return `${purpose}:${email.trim().toLowerCase()}`;
}

export function rememberOtp(email: string, purpose: string, otp: string) {
  if (!localResetAllowed()) return;
  codes.set(otpKey(email, purpose), { otp, at: Date.now() });
}

export function readOtp(email: string, purpose: string): string | null {
  if (!localResetAllowed()) return null;
  const row = codes.get(otpKey(email, purpose));
  if (!row) return null;
  if (Date.now() - row.at > 5 * 60 * 1000) {
    codes.delete(otpKey(email, purpose));
    return null;
  }
  return row.otp;
}

export function readResetLink(email: string): string | null {
  if (!localResetAllowed()) return null;
  const row = links.get(key(email));
  if (!row) return null;
  if (Date.now() - row.at > 15 * 60 * 1000) {
    links.delete(key(email));
    return null;
  }
  return row.url;
}
