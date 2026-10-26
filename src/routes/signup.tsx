import { createFileRoute } from "@tanstack/react-router";
import { CreateAccountScreen } from "@/components/marquee/login-screen";

export const Route = createFileRoute("/signup")({ component: CreateAccountScreen });
