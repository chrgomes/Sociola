import { createFileRoute } from "@tanstack/react-router";
import { LandingPage } from "@/components/marquee/landing";

export const Route = createFileRoute("/")({
  loader: () => ({ year: new Date().getFullYear() }),
  component: LandingPage,
});
