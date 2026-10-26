import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";

function clip(value: unknown, max: number) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

export const billingState = createServerFn({ method: "GET" })
  .validator((input: { orgId?: string }) => ({ orgId: clip(input?.orgId, 80) }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { readBillingState } = await import("./billing.server");
    return readBillingState(context.userId, data.orgId);
  });

export const startBillingCheckout = createServerFn({ method: "POST" })
  .validator((input: { orgId?: string; plan?: string; provider?: string }) => ({
    orgId: clip(input?.orgId, 80),
    plan: clip(input?.plan, 20),
    provider: clip(input?.provider, 20),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { beginCheckout } = await import("./billing.server");
    return beginCheckout(context.userId, data.orgId, data.plan, data.provider);
  });
