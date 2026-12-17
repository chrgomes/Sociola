import { createFileRoute } from "@tanstack/react-router";
import { AccountsScreen } from "@/components/sociola/desk";

export const Route = createFileRoute("/app/accounts")({ component: AccountsScreen });
