// @ts-check
/** Platform roles and the decisions the API must enforce. UI hiding is not a check. */

export const PLATFORM_ROLES = ["super", "operations", "security", "billing", "support", "integration"];

/** @typedef {(typeof PLATFORM_ROLES)[number]} PlatformRole */

export const PLATFORM_PERMISSIONS = [
  "users.read",
  "users.write",
  "users.delete",
  "orgs.read",
  "billing.read",
  "billing.adjust",
  "integrations.read",
  "integrations.write",
  "publishing.read",
  "publishing.control",
  "support.open",
  "flags.write",
  "audit.read",
  "roles.assign",
  "roles.assign_super",
  "incidents.manage",
  "tickets.manage",
  "backups.manage",
  "data.manage",
];

/** @type {Record<string, string[]>} */
const MATRIX = {
  super: [...PLATFORM_PERMISSIONS],
  operations: ["users.read", "orgs.read", "publishing.read", "publishing.control", "flags.write", "audit.read", "incidents.manage", "backups.manage"],
  security: ["users.read", "orgs.read", "audit.read", "roles.assign", "data.manage"],
  billing: ["orgs.read", "billing.read", "billing.adjust", "audit.read"],
  support: ["users.read", "orgs.read", "support.open", "audit.read", "tickets.manage"],
  integration: ["orgs.read", "integrations.read", "integrations.write", "publishing.read", "audit.read"],
};

/**
 * @param {string | null | undefined} role
 * @param {string} permission
 */
export function platformCan(role, permission) {
  if (!role || !MATRIX[role]) return false;
  return MATRIX[role].includes(permission);
}

/**
 * @param {string | null | undefined} role
 */
export function permissionsFor(role) {
  if (!role || !MATRIX[role]) return [];
  return [...MATRIX[role]];
}

/**
 * @param {{ actorRole: string | null, actorId: string, targetId: string, nextRole: string }} input
 */
export function assignDecision(input) {
  if (!input.actorId || input.actorId === input.targetId) {
    return { ok: false, error: "You cannot change your own platform role." };
  }
  if (!platformCan(input.actorRole, "roles.assign")) {
    return { ok: false, error: "Your platform role cannot assign roles." };
  }
  if (input.nextRole !== "none" && !PLATFORM_ROLES.includes(input.nextRole)) {
    return { ok: false, error: "Unknown platform role." };
  }
  if (input.nextRole === "super" && !platformCan(input.actorRole, "roles.assign_super")) {
    return { ok: false, error: "Only a super admin can grant super admin." };
  }
  return { ok: true };
}

/**
 * @param {{ actorRole: string | null, actorId: string, targetId: string, reason: string, targetIsLastSuper: boolean }} input
 */
export function suspendDecision(input) {
  if (!platformCan(input.actorRole, "users.write")) {
    return { ok: false, error: "Your platform role cannot suspend a login." };
  }
  if (!input.actorId || input.actorId === input.targetId) {
    return { ok: false, error: "You cannot suspend the login you are using." };
  }
  if (input.targetIsLastSuper) {
    return { ok: false, error: "The last super admin cannot be suspended." };
  }
  if (input.reason.trim().length < 8) {
    return { ok: false, error: "Enter a reason of at least 8 characters." };
  }
  return { ok: true };
}

/**
 * @param {{ role: string | null, reason: string, minutes: number }} input
 */
export function supportDecision(input) {
  if (!platformCan(input.role, "support.open")) {
    return { ok: false, error: "Your platform role cannot open a support session." };
  }
  const reason = input.reason.trim();
  if (reason.length < 8) return { ok: false, error: "Enter a reason of at least 8 characters." };
  const minutes = Math.min(60, Math.max(5, Math.round(Number(input.minutes) || 15)));
  return { ok: true, minutes, reason };
}
