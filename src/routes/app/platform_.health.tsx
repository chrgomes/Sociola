import { createFileRoute } from "@tanstack/react-router";
import { HealthDesk } from "@/components/sociola/platform-control-ui";

export const Route = createFileRoute("/app/platform_/health")({ component: HealthDesk });
