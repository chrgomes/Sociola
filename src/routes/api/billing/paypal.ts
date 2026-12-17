import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/billing/paypal")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handlePayPalWebhook } = await import("@/lib/sociola/billing.server");
        return handlePayPalWebhook(request);
      },
    },
  },
});
