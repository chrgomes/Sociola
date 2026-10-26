import { createFileRoute } from "@tanstack/react-router";
import { ApprovalsScreen } from "@/components/marquee/desk";

export const Route = createFileRoute("/app/approvals")({ component: ApprovalsScreen });
