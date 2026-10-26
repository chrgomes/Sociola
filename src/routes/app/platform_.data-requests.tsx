import { createFileRoute } from "@tanstack/react-router";
import { DataRequestDesk } from "@/components/marquee/platform-desks";

export const Route = createFileRoute("/app/platform_/data-requests")({ component: DataRequestDesk });
