import { createFileRoute } from "@tanstack/react-router";
import { IncidentDesk } from "@/components/marquee/platform-desks";

export const Route = createFileRoute("/app/platform_/incidents")({ component: IncidentDesk });
