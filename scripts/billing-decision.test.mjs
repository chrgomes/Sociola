import assert from "node:assert/strict";
import test from "node:test";
import { checkoutDecision } from "./billing-decision.mjs";

test("PayPal cannot replace an active Stripe subscription", () => {
  assert.equal(checkoutDecision({ provider: "paypal", currentProvider: "stripe", currentStatus: "active", plan: "studio" }).ok, false);
  assert.equal(checkoutDecision({ provider: "stripe", currentProvider: "paypal", currentStatus: "active", plan: "agency" }).ok, true);
  assert.equal(checkoutDecision({ provider: "paypal", currentProvider: "", currentStatus: "", plan: "studio" }).ok, true);
  assert.equal(checkoutDecision({ provider: "stripe", currentProvider: "", currentStatus: "", plan: "trial" }).ok, false);
});
