import { createFileRoute } from "@tanstack/react-router";
import { BillingScreen } from "@/components/sociola/desk";

export const Route = createFileRoute("/app/billing")({ component: BillingScreen });
