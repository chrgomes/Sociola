import { createFileRoute } from "@tanstack/react-router";
import { StudioScreen } from "@/components/marquee/desk";

export const Route = createFileRoute("/app/studio")({ component: StudioScreen });
