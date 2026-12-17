import { createFileRoute } from "@tanstack/react-router";
import { ListeningScreen } from "@/components/sociola/desk";

export const Route = createFileRoute("/app/listening")({ component: ListeningScreen });
