import { createFileRoute } from "@tanstack/react-router";
import { SettingsScreen } from "@/components/marquee/desk";

export const Route = createFileRoute("/app/settings")({ component: SettingsScreen });
