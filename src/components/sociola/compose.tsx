import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { addComment, deletePost, duplicatePost, getPostExtras, savePost, simulateFailure, cancelPost } from "@/lib/sociola/api";
import { PROVIDERS, can, formatWhen, providerById, reviewVariant } from "@/lib/sociola/domain";
import { run, useWorkspace } from "@/components/sociola/store";
import { Banner, Button, Card, Field, PageHeader, StatusPill, controlClass } from "@/components/sociola/ui";

export function ComposeScreen({ postId }: { postId: string }) {
  const { boot, reload } = useWorkspace();
  const navigate = useNavigate();
  const post = boot.posts.find((item) => item.id === postId);
  const existing = boot.variants.filter((item) => item.postId === post?.id);
  const writable = can(boot.role, "write", boot.access);
  const scheduler = can(boot.role, "schedule", boot.access);
  const [brandId, setBrandId] = useState(post?.brandId ?? boot.brands[0]?.id ?? "");
  const [campaignId, setCampaignId] = useState(post?.campaignId ?? "");
  const [master, setMaster] = useState(post?.masterCaption ?? "");
  const [notes, setNotes] = useState(post?.notes ?? "");
  const [tags, setTags] = useState(post?.tags ?? "");
  const [when, setWhen] = useState("");
  const [providers, setProviders] = useState<string[]>(existing.map((item) => item.provider));
  const [drafts, setDrafts] = useState<Record<string, { caption: string; title: string; alt: string; accountId: string; mediaIds: string[] }>>(
    () => {
      const map: Record<string, { caption: string; title: string; alt: string; accountId: string; mediaIds: string[] }> = {};
      for (const variant of existing) {
        map[variant.provider] = {
          caption: variant.caption,
          title: variant.title,
          alt: variant.altText,
          accountId: variant.accountId ?? "",
          mediaIds: variant.mediaIds,
        };
      }
      return map;
    },
  );
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const savedVariants = boot.variants.filter((item) => item.postId === post?.id);
  // Load the saved post into the form when it opens or its saved data changes.
  // Done while rendering (React's pattern for state that follows props), so a
  // reload that returns the same data leaves unsaved edits alone.
  const savedKey = post ? JSON.stringify([post.id, post.updatedAt, savedVariants]) : "";
  const [loadedKey, setLoadedKey] = useState("");
  if (post && loadedKey !== savedKey) {
    setLoadedKey(savedKey);
    setBrandId(post.brandId ?? "");
    setCampaignId(post.campaignId ?? "");
    setMaster(post.masterCaption);
    setNotes(post.notes);
    setTags(post.tags);
    const next: Record<string, { caption: string; title: string; alt: string; accountId: string; mediaIds: string[] }> = {};
    const names: string[] = [];
    for (const variant of savedVariants) {
      names.push(variant.provider);
      next[variant.provider] = {
        caption: variant.caption,
        title: variant.title,
        alt: variant.altText,
        accountId: variant.accountId ?? "",
        mediaIds: variant.mediaIds,
      };
    }
    setProviders(names);
    setDrafts(next);
  }
  const extras = useQuery({
    queryKey: ["post", boot.org.id, postId],
    enabled: Boolean(postId),
    queryFn: () => getPostExtras({ data: { orgId: boot.org.id, postId } }),
  });
  const locked = post?.status === "sandbox_recorded";

  function patch(provider: string, partial: Partial<(typeof drafts)[string]>) {
    setDrafts((rows) => ({
      ...rows,
      [provider]: {
        caption: rows[provider]?.caption ?? master,
        title: rows[provider]?.title ?? "",
        alt: rows[provider]?.alt ?? "",
        accountId: rows[provider]?.accountId ?? "",
        mediaIds: rows[provider]?.mediaIds ?? [],
        ...partial,
      },
    }));
  }

  function toggle(provider: string) {
    setProviders((current) => {
      if (current.includes(provider)) return current.filter((item) => item !== provider);
      patch(provider, {});
      return [...current, provider];
    });
  }

  function payload(intent: "draft" | "submit" | "schedule") {
    return {
      orgId: boot.org.id,
      id: post?.id ?? null,
      brandId: brandId || null,
      campaignId: campaignId || null,
      masterCaption: master,
      notes,
      tags,
      intent,
      scheduledAt: when || null,
      variants: providers.map((provider) => {
        const row = drafts[provider] ?? { caption: master, title: "", alt: "", accountId: "", mediaIds: [] };
        return {
          provider,
          accountId: row.accountId || null,
          caption: row.caption,
          title: row.title,
          altText: row.alt,
          mediaIds: row.mediaIds,
        };
      }),
    };
  }

  async function save(intent: "draft" | "submit" | "schedule") {
    setBusy(true);
    const result = await run(() => savePost({ data: payload(intent) }), reload);
    setBusy(false);
    if (result.ok && "id" in result && result.id) {
      toast.success(intent === "draft" ? "Draft saved" : intent === "submit" ? "Sent for approval" : "Queued in sandbox");
      await navigate({ to: "/app/compose", search: { post: result.id } });
    }
  }

  return (
    <div>
      <PageHeader
        kicker="Composer"
        title={post ? "Edit post" : "New post"}
        lede="One master draft, then a variant per network. Limits are checked here and again on the server."
        action={post ? <StatusPill status={post.status} sample={post.isSample} /> : null}
      />
      {locked ? (
        <Banner>This sandbox record is locked so the log stays intact. Duplicate it if you need another draft.</Banner>
      ) : null}
      {!writable ? <Banner>Your role can view this post but cannot edit it.</Banner> : null}
      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <Card className="grid gap-4">
          <Field label="Master caption">
            <textarea className={`${controlClass} min-h-36 py-3`} value={master} disabled={!writable || locked} onChange={(event) => setMaster(event.target.value)} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Brand">
              <select className={controlClass} value={brandId} disabled={!writable || locked} onChange={(event) => setBrandId(event.target.value)}>
                <option value="">None</option>
                {boot.brands.map((brand) => (
                  <option key={brand.id} value={brand.id}>
                    {brand.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Campaign">
              <select className={controlClass} value={campaignId} disabled={!writable || locked} onChange={(event) => setCampaignId(event.target.value)}>
                <option value="">None</option>
                {boot.campaigns.map((campaign) => (
                  <option key={campaign.id} value={campaign.id}>
                    {campaign.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Networks">
            <div className="flex flex-wrap gap-2">
              {PROVIDERS.map((provider) => {
                const on = providers.includes(provider.id);
                return (
                  <button
                    key={provider.id}
                    type="button"
                    disabled={!writable || locked}
                    onClick={() => toggle(provider.id)}
                    className={`min-h-11 rounded-full px-3 text-sm ${on ? "bg-ink text-paper" : "bg-chip text-ink"}`}
                  >
                    {provider.label}
                  </button>
                );
              })}
            </div>
          </Field>
          {providers.map((provider) => {
            const spec = providerById(provider);
            const row = drafts[provider] ?? { caption: "", title: "", alt: "", accountId: "", mediaIds: [] as string[] };
            const media = boot.media.filter((item) => row.mediaIds.includes(item.id)).map((item) => ({ mime: item.mime, width: item.width, height: item.height }));
            const review = spec
              ? reviewVariant({ provider, caption: row.caption, title: row.title, altText: row.alt, media, forPublish: true })
              : { errors: [], warnings: [] };
            const accounts = boot.accounts.filter((account) => account.provider === provider && account.status === "sandbox");
            return (
              <div key={provider} className="grid gap-3 rounded-2xl border border-line p-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-medium">{spec?.label}</h2>
                  <span className="text-xs tabular-nums text-muted">
                    {row.caption.length}/{spec?.captionMax}
                  </span>
                </div>
                {spec?.needsTitle ? (
                  <Field label="Title">
                    <input className={controlClass} value={row.title} disabled={!writable || locked} onChange={(event) => patch(provider, { title: event.target.value })} />
                  </Field>
                ) : null}
                <Field label="Caption">
                  <textarea className={`${controlClass} min-h-24 py-3`} value={row.caption} disabled={!writable || locked} onChange={(event) => patch(provider, { caption: event.target.value })} />
                </Field>
                <Field label="Alternative text">
                  <input className={controlClass} value={row.alt} disabled={!writable || locked} onChange={(event) => patch(provider, { alt: event.target.value })} />
                </Field>
                <Field label="Sandbox account">
                  <select className={controlClass} value={row.accountId} disabled={!writable || locked} onChange={(event) => patch(provider, { accountId: event.target.value })}>
                    <option value="">No account yet</option>
                    {accounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        @{account.handle}
                        {account.isSample ? " (sample)" : ""}
                      </option>
                    ))}
                  </select>
                </Field>
                {boot.media.length > 0 ? (
                  <fieldset className="grid gap-2">
                    <legend className="text-sm font-medium text-muted">Library files</legend>
                    {boot.media.map((item) => (
                      <label key={item.id} className="flex min-h-11 items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={row.mediaIds.includes(item.id)}
                          disabled={!writable || locked}
                          onChange={(event) => {
                            const mediaIds = event.target.checked ? [...row.mediaIds, item.id] : row.mediaIds.filter((id) => id !== item.id);
                            patch(provider, { mediaIds });
                          }}
                        />
                        {item.name}
                      </label>
                    ))}
                  </fieldset>
                ) : null}
                {review.errors.map((item) => (
                  <p key={item} className="text-sm text-bad">{item}</p>
                ))}
                {review.warnings.map((item) => (
                  <p key={item} className="text-sm text-warn">{item}</p>
                ))}
              </div>
            );
          })}
          <Field label="Internal notes">
            <textarea className={`${controlClass} min-h-20 py-3`} value={notes} disabled={!writable || locked} onChange={(event) => setNotes(event.target.value)} />
          </Field>
          <Field label="Tags">
            <input className={controlClass} value={tags} disabled={!writable || locked} onChange={(event) => setTags(event.target.value)} placeholder="launch, weekly" />
          </Field>
          {boot.templates.length > 0 ? (
            <Field label="Template">
              <select
                className={controlClass}
                defaultValue=""
                onChange={(event) => {
                  const template = boot.templates.find((item) => item.id === event.target.value);
                  if (template) setMaster(template.body);
                }}
              >
                <option value="">Insert a template</option>
                {boot.templates.map((template) => (
                  <option key={template.id} value={template.id}>{template.name}</option>
                ))}
              </select>
            </Field>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button disabled={!writable || locked || busy} onClick={() => void save("draft")}>Save draft</Button>
            <Button variant="quiet" disabled={!writable || locked || busy} onClick={() => void save("submit")}>Submit for approval</Button>
          </div>
          {scheduler ? (
            <div className="grid gap-3 border-t border-line pt-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <Field label={`Queue time (${boot.org.timezone})`}>
                <input className={controlClass} type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} />
              </Field>
              <Button disabled={locked || busy || !when} onClick={() => void save("schedule")}>Queue in sandbox</Button>
            </div>
          ) : (
            <p className="text-sm text-muted">Your role can submit work, not queue it.</p>
          )}
          {boot.org.requireApproval && scheduler && boot.role !== "owner" && boot.role !== "admin" ? (
            <p className="text-sm text-muted">This workspace requires approval before a post can be queued, unless it is already approved.</p>
          ) : null}
        </Card>
        <div className="grid content-start gap-3">
          {post ? (
            <Card className="grid gap-2">
              <h2 className="font-medium">Record</h2>
              <p className="text-sm text-muted">{formatWhen(post.scheduledAt, boot.org.timezone)}</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="quiet" disabled={!writable || busy} onClick={() => void run(() => duplicatePost({ data: { orgId: boot.org.id, postId: post.id } }), reload).then((result) => {
                  if (result.ok && "id" in result && result.id) void navigate({ to: "/app/compose", search: { post: result.id } });
                })}>Duplicate</Button>
                {scheduler && ["scheduled", "approved", "failed", "pending_approval"].includes(post.status) ? (
                  <Button variant="quiet" disabled={busy} onClick={() => void run(() => cancelPost({ data: { orgId: boot.org.id, postId: post.id } }), reload)}>Cancel</Button>
                ) : null}
                {scheduler ? (
                  <Button variant="quiet" disabled={busy} onClick={() => void run(() => simulateFailure({ data: { orgId: boot.org.id, postId: post.id } }), reload)}>Simulate failure</Button>
                ) : null}
              </div>
              <p className="text-xs text-muted">Simulate failure writes a Sociola log only. No network is contacted.</p>
              {confirmDelete ? (
                <Button variant="danger" disabled={busy} onClick={() => void run(() => deletePost({ data: { orgId: boot.org.id, postId: post.id } }), reload).then(() => navigate({ to: "/app/calendar" }))}>Confirm delete</Button>
              ) : (
                <Button variant="danger" disabled={!writable} onClick={() => setConfirmDelete(true)}>Delete</Button>
              )}
            </Card>
          ) : null}
          <Card className="grid gap-2">
            <h2 className="font-medium">Attempts</h2>
            {(extras.data?.attempts.length ?? 0) === 0 ? <p className="text-sm text-muted">No queue attempt yet.</p> : null}
            {extras.data?.attempts.map((attempt) => (
              <p key={attempt.createdAt + attempt.provider} className="text-sm text-pretty">
                <span className="font-medium">{attempt.outcome}</span> · {attempt.detail}
              </p>
            ))}
          </Card>
          <Card className="grid gap-2">
            <h2 className="font-medium">Notes</h2>
            {extras.data?.comments.map((item) => (
              <p key={item.createdAt + item.body} className="text-sm"><span className="font-medium">{item.author}.</span> {item.body}</p>
            ))}
            <textarea className={`${controlClass} min-h-20 py-3`} value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Internal comment" />
            <Button
              variant="quiet"
              disabled={!post || busy}
              onClick={() => void run(() => addComment({ data: { orgId: boot.org.id, postId: post?.id ?? "", body: comment } }), reload).then((result) => {
                if (result.ok) setComment("");
              })}
            >
              Add note
            </Button>
          </Card>
          <Card className="grid gap-2">
            <h2 className="font-medium">Versions</h2>
            {(extras.data?.versions.length ?? 0) === 0 ? <p className="text-sm text-muted">Versions appear after you save.</p> : null}
            {extras.data?.versions.map((version) => (
              <button
                key={version.id}
                type="button"
                className="text-left text-sm text-muted"
                onClick={() => {
                  try {
                    const snapshot = JSON.parse(version.snapshot) as { master?: string };
                    if (snapshot.master) setMaster(snapshot.master);
                  } catch {
                    toast.error("That version could not be read.");
                  }
                }}
              >
                {formatWhen(version.createdAt, boot.org.timezone)} · load caption
              </button>
            ))}
          </Card>
        </div>
      </div>
    </div>
  );
}
