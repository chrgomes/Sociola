/**
 * True only for a local development server. Demo logins, on-screen email codes
 * and reset links exist only here; a deployed app (production build, or any
 * Vercel environment) never gets them.
 */
export function isLocalDev(): boolean {
  return process.env.NODE_ENV !== "production" && !process.env.VERCEL;
}

/**
 * Demo logins with published passwords, including those seeded by earlier
 * versions of this app under its former names. They exist only on a local
 * development server; a deployed app refuses them and removes their access.
 */
export const SEEDED_LOGINS: readonly string[] = [
  "admin@sociola.app",
  "super@sociola.app",
  "admin@socialynx.app",
  "super@socialynx.app",
  "admin@marquee.app",
  "super@marquee.app",
];

/** True when `email` is a seeded demo login and this is not a local development server. */
export function isBlockedSeededLogin(email: string | null | undefined): boolean {
  if (isLocalDev() || !email) return false;
  return SEEDED_LOGINS.includes(email.trim().toLowerCase());
}
