import { createFileRoute } from "@tanstack/react-router";
import { RevenueDesk } from "@/components/marquee/platform-control-ui";

export const Route = createFileRoute("/app/platform_/revenue")({ component: RevenueDesk });
