import { createFileRoute } from "@tanstack/react-router";
import { TeamScreen } from "@/components/sociola/desk";

export const Route = createFileRoute("/app/team")({ component: TeamScreen });
