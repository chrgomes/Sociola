import { createFileRoute } from "@tanstack/react-router";
import { TicketDesk } from "@/components/marquee/platform-desks";

export const Route = createFileRoute("/app/platform_/tickets")({ component: TicketDesk });
