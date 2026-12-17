import { createFileRoute } from "@tanstack/react-router";
import { StudioScreen } from "@/components/sociola/desk";

export const Route = createFileRoute("/app/studio")({ component: StudioScreen });
