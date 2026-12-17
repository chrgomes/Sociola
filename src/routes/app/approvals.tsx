import { createFileRoute } from "@tanstack/react-router";
import { ApprovalsScreen } from "@/components/sociola/desk";

export const Route = createFileRoute("/app/approvals")({ component: ApprovalsScreen });
