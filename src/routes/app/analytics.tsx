import { createFileRoute } from "@tanstack/react-router";
import { AnalyticsScreen } from "@/components/marquee/desk";

export const Route = createFileRoute("/app/analytics")({ component: AnalyticsScreen });
