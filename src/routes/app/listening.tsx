import { createFileRoute } from "@tanstack/react-router";
import { ListeningScreen } from "@/components/marquee/desk";

export const Route = createFileRoute("/app/listening")({ component: ListeningScreen });
