import { createFileRoute } from "@tanstack/react-router";
import { SettingsScreen } from "@/components/sociola/desk";

export const Route = createFileRoute("/app/settings")({ component: SettingsScreen });
