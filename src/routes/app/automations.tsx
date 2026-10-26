import { createFileRoute } from "@tanstack/react-router";
import { AutomationsScreen } from "@/components/marquee/desk";

export const Route = createFileRoute("/app/automations")({ component: AutomationsScreen });
