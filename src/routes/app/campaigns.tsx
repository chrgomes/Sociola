import { createFileRoute } from "@tanstack/react-router";
import { CampaignsScreen } from "@/components/marquee/desk";

export const Route = createFileRoute("/app/campaigns")({ component: CampaignsScreen });
