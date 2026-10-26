import assert from "node:assert/strict";
import test from "node:test";
import { assignDecision, platformCan, supportDecision, suspendDecision } from "./platform-access.mjs";

test("a member has no platform permission", () => {
  assert.equal(platformCan(null, "users.read"), false);
  assert.equal(platformCan("editor", "orgs.read"), false);
});

test("support can read and open a session, not delete or publish", () => {
  assert.equal(platformCan("support", "support.open"), true);
  assert.equal(platformCan("support", "users.delete"), false);
  assert.equal(platformCan("support", "publishing.control"), false);
  assert.equal(platformCan("support", "billing.adjust"), false);
});

test("security cannot grant super admin", () => {
  const decision = assignDecision({ actorRole: "security", actorId: "a", targetId: "b", nextRole: "super" });
  assert.equal(decision.ok, false);
});

test("nobody can change their own platform role", () => {
  const decision = assignDecision({ actorRole: "super", actorId: "a", targetId: "a", nextRole: "support" });
  assert.equal(decision.ok, false);
});

test("super can grant super admin to someone else", () => {
  const decision = assignDecision({ actorRole: "super", actorId: "a", targetId: "b", nextRole: "super" });
  assert.equal(decision.ok, true);
});

test("a login cannot be suspended by support, by itself, or if it is the last super admin", () => {
  const base = { actorId: "a", targetId: "b", reason: "Repeated abuse of the trial", targetIsLastSuper: false };
  assert.equal(suspendDecision({ ...base, actorRole: "support" }).ok, false);
  assert.equal(suspendDecision({ ...base, actorRole: "super", actorId: "a", targetId: "a" }).ok, false);
  assert.equal(suspendDecision({ ...base, actorRole: "super", targetIsLastSuper: true }).ok, false);
  assert.equal(suspendDecision({ ...base, actorRole: "super", reason: "short" }).ok, false);
  assert.equal(suspendDecision({ ...base, actorRole: "super" }).ok, true);
});

test("desk access stays with the matching platform role", () => {
  assert.equal(platformCan("operations", "incidents.manage"), true);
  assert.equal(platformCan("operations", "backups.manage"), true);
  assert.equal(platformCan("operations", "tickets.manage"), false);
  assert.equal(platformCan("support", "tickets.manage"), true);
  assert.equal(platformCan("support", "incidents.manage"), false);
  assert.equal(platformCan("security", "data.manage"), true);
  assert.equal(platformCan("billing", "data.manage"), false);
  assert.equal(platformCan("super", "data.manage"), true);
});

test("support session requires a reason and stays within an hour", () => {
  assert.equal(supportDecision({ role: "support", reason: "short", minutes: 15 }).ok, false);
  const ok = supportDecision({ role: "support", reason: "Customer cannot see posts", minutes: 90 });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.minutes, 60);
  assert.equal(supportDecision({ role: "billing", reason: "Customer cannot see posts", minutes: 15 }).ok, false);
});
