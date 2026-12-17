import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/billing/stripe")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleStripeWebhook } = await import("@/lib/sociola/billing.server");
        return handleStripeWebhook(request);
      },
    },
  },
});
