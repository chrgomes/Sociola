import { createFileRoute } from "@tanstack/react-router";
import { TeamScreen } from "@/components/marquee/desk";

export const Route = createFileRoute("/app/team")({ component: TeamScreen });
