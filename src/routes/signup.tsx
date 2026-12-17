import { createFileRoute } from "@tanstack/react-router";
import { CreateAccountScreen } from "@/components/sociola/login-screen";

export const Route = createFileRoute("/signup")({ component: CreateAccountScreen });
