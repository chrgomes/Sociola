import { createFileRoute } from "@tanstack/react-router";
import { DashboardScreen } from "@/components/sociola/desk";

export const Route = createFileRoute("/app/")({ component: DashboardScreen });
