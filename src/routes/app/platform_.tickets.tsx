import { createFileRoute } from "@tanstack/react-router";
import { TicketDesk } from "@/components/sociola/platform-desks";

export const Route = createFileRoute("/app/platform_/tickets")({ component: TicketDesk });
