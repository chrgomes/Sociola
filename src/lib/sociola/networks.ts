import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { PROVIDERS, type ProviderId } from "@/lib/sociola/domain";

export type NetworkSpec = {
  id: ProviderId;
  clientIdEnv: string;
  clientSecretEnv: string;
  scopes: string;
  pkce: boolean;
  needsPublicMedia: boolean;
  apiVersion: string;
  reviewedOn: string;
  textPublish: boolean;
};

export const NETWORKS: NetworkSpec[] = [
  { id: "instagram", clientIdEnv: "INSTAGRAM_CLIENT_ID", clientSecretEnv: "INSTAGRAM_CLIENT_SECRET", scopes: "instagram_business_basic,instagram_business_content_publish", pkce: false, needsPublicMedia: true, apiVersion: "Instagram API with Instagram Login", reviewedOn: "2026-10-20", textPublish: false },
  { id: "facebook", clientIdEnv: "FACEBOOK_CLIENT_ID", clientSecretEnv: "FACEBOOK_CLIENT_SECRET", scopes: "pages_show_list,pages_manage_posts,pages_read_engagement", pkce: false, needsPublicMedia: false, apiVersion: "Graph v21.0", reviewedOn: "2026-10-20", textPublish: true },
  { id: "linkedin", clientIdEnv: "LINKEDIN_CLIENT_ID", clientSecretEnv: "LINKEDIN_CLIENT_SECRET", scopes: "openid profile w_member_social", pkce: false, needsPublicMedia: false, apiVersion: "Posts API 202510", reviewedOn: "2026-10-20", textPublish: true },
  { id: "tiktok", clientIdEnv: "TIKTOK_CLIENT_ID", clientSecretEnv: "TIKTOK_CLIENT_SECRET", scopes: "user.info.basic,video.publish", pkce: true, needsPublicMedia: true, apiVersion: "Login Kit v2", reviewedOn: "2026-10-20", textPublish: false },
  { id: "youtube", clientIdEnv: "YOUTUBE_CLIENT_ID", clientSecretEnv: "YOUTUBE_CLIENT_SECRET", scopes: "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly", pkce: false, needsPublicMedia: true, apiVersion: "YouTube Data v3", reviewedOn: "2026-10-20", textPublish: false },
  { id: "pinterest", clientIdEnv: "PINTEREST_CLIENT_ID", clientSecretEnv: "PINTEREST_CLIENT_SECRET", scopes: "boards:read,pins:write,user_accounts:read", pkce: false, needsPublicMedia: true, apiVersion: "Pinterest API v5", reviewedOn: "2026-10-20", textPublish: false },
  { id: "x", clientIdEnv: "X_CLIENT_ID", clientSecretEnv: "X_CLIENT_SECRET", scopes: "tweet.read tweet.write users.read offline.access", pkce: true, needsPublicMedia: false, apiVersion: "X API v2", reviewedOn: "2026-10-20", textPublish: true },
  { id: "threads", clientIdEnv: "THREADS_CLIENT_ID", clientSecretEnv: "THREADS_CLIENT_SECRET", scopes: "threads_basic,threads_content_publish", pkce: false, needsPublicMedia: false, apiVersion: "Threads API v1.0", reviewedOn: "2026-10-20", textPublish: true },
  { id: "google_business", clientIdEnv: "GOOGLE_BUSINESS_CLIENT_ID", clientSecretEnv: "GOOGLE_BUSINESS_CLIENT_SECRET", scopes: "https://www.googleapis.com/auth/business.manage", pkce: false, needsPublicMedia: false, apiVersion: "Business Profile v4", reviewedOn: "2026-10-20", textPublish: true },
];

export function networkById(id: string): NetworkSpec | undefined {
  return NETWORKS.find((item) => item.id === id);
}

export function callbackPath(id: string) {
  return `/api/networks/callback/${id}`;
}

export const networkKeyStatus = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async () => {
    const { keyStatus } = await import("./networks.server");
    return keyStatus();
  });

export const beginNetworkConnect = createServerFn({ method: "POST" })
  .validator((input: { orgId?: string; provider?: string }) => ({
    orgId: String(input?.orgId ?? "").slice(0, 80),
    provider: String(input?.provider ?? "").slice(0, 40),
  }))
  .middleware([authMiddleware])
  .handler(async ({ context, data }): Promise<{ ok: true; url: string } | { ok: false; error: string }> => {
    const { beginConnect } = await import("./networks.server");
    return beginConnect(context.userId, data.orgId, data.provider);
  });

export const networkLabels = Object.fromEntries(PROVIDERS.map((item) => [item.id, item.label])) as Record<ProviderId, string>;
