import { createFileRoute } from "@tanstack/react-router";
import { PlatformScreen } from "@/components/sociola/platform";

export const Route = createFileRoute("/app/platform")({ component: PlatformScreen });
