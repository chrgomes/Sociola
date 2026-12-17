import { createFileRoute } from "@tanstack/react-router";
import { InboxScreen } from "@/components/sociola/desk";

export const Route = createFileRoute("/app/inbox")({ component: InboxScreen });
