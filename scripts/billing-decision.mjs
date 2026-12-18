// @ts-check
/** Stripe is the subscription of record. PayPal cannot replace an active Stripe plan. */

/**
 * @param {{ provider: string, currentProvider: string, currentStatus: string, plan: string }} input
 * @returns {{ ok: true } | { ok: false, error: string }}
 */
export function checkoutDecision(input) {
  if (input.plan !== "influencer" && input.plan !== "studio" && input.plan !== "agency") {
    return { ok: false, error: "Choose Influencer, Studio, or Agency. Trial is not charged." };
  }
  if (input.provider !== "stripe" && input.provider !== "paypal") {
    return { ok: false, error: "Choose Stripe or PayPal." };
  }
  if (input.provider === "paypal" && input.currentProvider === "stripe" && input.currentStatus === "active") {
    return { ok: false, error: "Stripe is the active subscription. Cancel it before using PayPal." };
  }
  return { ok: true };
}
