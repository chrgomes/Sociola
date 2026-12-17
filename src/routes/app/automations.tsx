import { createFileRoute } from "@tanstack/react-router";
import { AutomationsScreen } from "@/components/sociola/desk";

export const Route = createFileRoute("/app/automations")({ component: AutomationsScreen });
