import { createFileRoute } from "@tanstack/react-router";
import { InboxScreen } from "@/components/marquee/desk";

export const Route = createFileRoute("/app/inbox")({ component: InboxScreen });
