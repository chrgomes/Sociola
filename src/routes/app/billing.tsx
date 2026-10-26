import { createFileRoute } from "@tanstack/react-router";
import { BillingScreen } from "@/components/marquee/desk";

export const Route = createFileRoute("/app/billing")({ component: BillingScreen });
