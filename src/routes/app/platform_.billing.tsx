import { createFileRoute } from "@tanstack/react-router";
import { BillingDesk } from "@/components/sociola/platform-desks";

export const Route = createFileRoute("/app/platform_/billing")({ component: BillingDesk });
