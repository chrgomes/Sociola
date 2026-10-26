import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/networks/callback/$provider")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const { finishConnect } = await import("@/lib/marquee/networks.server");
        return finishConnect(request, params.provider);
      },
    },
  },
});
