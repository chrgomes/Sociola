import { createFileRoute } from "@tanstack/react-router";
import { CalendarScreen } from "@/components/marquee/desk";

export const Route = createFileRoute("/app/calendar")({ component: CalendarScreen });
