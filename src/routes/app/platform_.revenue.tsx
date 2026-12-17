import { createFileRoute } from "@tanstack/react-router";
import { RevenueDesk } from "@/components/sociola/platform-control-ui";

export const Route = createFileRoute("/app/platform_/revenue")({ component: RevenueDesk });
