import { createFileRoute } from "@tanstack/react-router";
import { CalendarScreen } from "@/components/sociola/desk";

export const Route = createFileRoute("/app/calendar")({ component: CalendarScreen });
