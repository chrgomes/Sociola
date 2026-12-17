import { createFileRoute } from "@tanstack/react-router";
import { CampaignsScreen } from "@/components/sociola/desk";

export const Route = createFileRoute("/app/campaigns")({ component: CampaignsScreen });
