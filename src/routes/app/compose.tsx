import { createFileRoute } from "@tanstack/react-router";
import { ComposeScreen } from "@/components/sociola/compose";

type ComposeSearch = { post: string };

export const Route = createFileRoute("/app/compose")({
  validateSearch: (search: Record<string, unknown>): ComposeSearch => ({
    post: typeof search.post === "string" ? search.post : "",
  }),
  component: function ComposeRoute() {
    const { post } = Route.useSearch();
    return <ComposeScreen key={post || "new"} postId={post} />;
  },
});
