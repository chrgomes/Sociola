import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  addListening,
  addThreadMessage,
  bulkSchedule,
  connectAccount,
  createOrg,
  decideApproval,
  deleteAutomation,
  deleteBrand,
  deleteCampaign,
  deleteListening,
  deleteMedia,
  deleteOrg,
  deleteReply,
  deleteTemplate,
  disconnectAccount,
  exportWorkspace,
  generateCopy,
  generateImage,
  draftWeek,
  inviteMember,
  listMedia,
  listPublishJobs,
  loadSample,
  purgeSample,
  recoverPublishJob,
  removeMember,
  reschedulePost,
  saveAutomation,
  saveBrand,
  saveCampaign,
  saveChatHook,
  saveMedia,
  saveReply,
  saveRoleAccess,
  saveTemplate,
  testChatHook,
  saveThread,
  setMemberRole,
  setPlan,
  setSuspended,
  sweepNow,
  toggleAutomation,
  updateOrg,
  updateThread,
  getThread,
} from "@/lib/sociola/api";
import {
  PLANS,
  PROVIDERS,
  STATUS_LABEL,
  TIMEZONES,
  ASSIGNABLE_ACCESS,
  ASSIGNABLE_ROLES,
  accessFor,
  can,
  dayKey,
  formatWhen,
  monthCells,
  planById,
  providerById,
} from "@/lib/sociola/domain";
import { NETWORKS, beginNetworkConnect, callbackPath, networkKeyStatus } from "@/lib/sociola/networks";
import { billingState, startBillingCheckout } from "@/lib/sociola/billing";
import { run, useWorkspace } from "@/components/sociola/store";
import { authClient } from "@/lib/auth/client";
import { passwordProblem } from "@/lib/auth/password-policy";
import { Banner, Button, Card, Empty, Field, PageHeader, StatusPill, controlClass } from "@/components/sociola/ui";
import type { Post } from "@/lib/sociola/api";

function useSaver() {
  const { reload } = useWorkspace();
  const [busy, setBusy] = useState(false);
  async function go<T>(task: () => Promise<T>) {
    setBusy(true);
    try {
      return await task();
    } finally {
      setBusy(false);
    }
  }
  return { busy, reload, go };
}

/** The page's query string; empty on the server. Workspace screens render only in the browser. */
function searchParams() {
  return new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
}

/** A "1" flag kept in localStorage; false on the server or when storage is blocked. */
function storedFlag(key: string) {
  try {
    return typeof window !== "undefined" && localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

export function DashboardScreen() {
  const { boot } = useWorkspace();
  const navigate = useNavigate();
  const toConsole = boot.platformRole === "super";
  useEffect(() => {
    if (toConsole) void navigate({ to: "/app/platform", replace: true });
  }, [toConsole, navigate]);
  // Hooks below must run on every render, so the dashboard is its own component.
  return toConsole ? null : <Dashboard />;
}

function Dashboard() {
  const { boot, reload } = useWorkspace();
  const { busy, go } = useSaver();
  const [brand, setBrand] = useState("");
  const [network, setNetwork] = useState("");
  const [status, setStatus] = useState("");
  const posts = boot.posts.filter((post) => {
    if (brand && post.brandId !== brand) return false;
    if (status && post.status !== status) return false;
    if (network && !boot.variants.some((variant) => variant.postId === post.id && variant.provider === network)) return false;
    return true;
  });
  const count = (value: string) => boot.posts.filter((post) => post.status === value).length;
  const upcoming = boot.posts.filter((post) => post.status === "scheduled").slice(0, 6);
  const hasSample = boot.posts.some((post) => post.isSample) || boot.brands.some((item) => item.isSample);
  const setup = [
    [boot.brands.some((item) => item.name.trim().length > 0), "Name a brand"],
    [boot.accounts.length > 0, "Add or connect a social account"],
    [boot.posts.some((item) => !item.isSample), "Write a post that is not a sample"],
    [boot.members.length > 1, "Invite another person, if you work with a team"],
  ] as const;
  const setupDone = setup.filter(([done]) => done).length;
  const [closedNow, setClosedNow] = useState<string[]>([]);
  const setupClosed = closedNow.includes(boot.org.id) || storedFlag(`setup-closed:${boot.org.id}`);
  function closeSetup() {
    setClosedNow((current) => [...current, boot.org.id]);
    try {
      localStorage.setItem(`setup-closed:${boot.org.id}`, "1");
    } catch {
      /* The card still closes for this visit. */
    }
  }

  return (
    <div className="grid gap-5">
      <PageHeader
        kicker={boot.org.name}
        title="Today"
        lede={`${boot.role} · ${boot.org.timezone}. Counts below are workspace records, not network analytics.`}
        action={
          <Link to="/app/compose" search={{ post: "" }} className="inline-flex min-h-11 items-center rounded-lg bg-ink px-4 text-sm font-medium text-paper">
            Create post
          </Link>
        }
      />
      <Banner>
        A due post is sent only when that network is connected and accepts it. A sandbox handle is recorded here and is not sent. Instagram, TikTok, YouTube, and Pinterest cannot be queued for publishing, because files stay private.
      </Banner>
      {setupClosed || setupDone >= 3 ? null : (
      <Card>
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-medium">First setup</h2>
          <Button variant="quiet" onClick={closeSetup}>Close</Button>
        </div>
        <ul className="mt-3 grid gap-2 text-sm">
          {setup.map(([done, label]) => (
            <li key={label} className="flex min-h-11 items-center gap-2">
              <span className={done ? "text-ink" : "text-muted"} aria-hidden="true">{done ? "Done" : "Open"}</span>
              <span className={done ? "text-muted line-through" : ""}>{label}</span>
            </li>
          ))}
        </ul>
      </Card>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          ["Drafts", count("draft")],
          ["In review", count("pending_approval")],
          ["Queued", count("scheduled")],
          ["Sandbox", count("sandbox_recorded")],
          ["Failed", count("failed")],
        ].map(([label, value]) => (
          <Card key={String(label)}>
            <p className="text-xs font-medium tracking-wide text-muted uppercase">{label}</p>
            <p className="mt-2 font-display text-4xl tabular-nums">{value}</p>
          </Card>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <select className={controlClass} value={brand} onChange={(event) => setBrand(event.target.value)} aria-label="Filter by brand">
          <option value="">All brands</option>
          {boot.brands.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <select className={controlClass} value={network} onChange={(event) => setNetwork(event.target.value)} aria-label="Filter by network">
          <option value="">All networks</option>
          {PROVIDERS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
        <select className={controlClass} value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Filter by status">
          <option value="">All statuses</option>
          {Object.entries(STATUS_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>
      {posts.length === 0 ? (
        <Empty
          title="No posts in this view"
          body="Start a draft, or load a clearly labeled sample week if you want to see the queue move."
          action={
            <div className="flex flex-wrap gap-2">
              <Link to="/app/compose" search={{ post: "" }} className="inline-flex min-h-11 items-center rounded-lg bg-ink px-4 text-sm font-medium text-paper">Start a draft</Link>
              {can(boot.role, "write", boot.access) && !hasSample ? (
                <Button variant="quiet" disabled={busy} onClick={() => void go(() => run(() => loadSample({ data: { orgId: boot.org.id } }), reload))}>Load sample week</Button>
              ) : null}
            </div>
          }
        />
      ) : (
        <Card className="grid gap-3">
          {posts.slice(0, 12).map((post) => (
            <PostLine key={post.id} post={post} />
          ))}
        </Card>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="font-medium">Upcoming queue</h2>
          {upcoming.length === 0 ? <p className="mt-2 text-sm text-muted">Nothing is queued.</p> : null}
          <ul className="mt-3 grid gap-2">
            {upcoming.map((post) => (
              <li key={post.id} className="text-sm">{formatWhen(post.scheduledAt, boot.org.timezone)} · {post.masterCaption.slice(0, 80)}</li>
            ))}
          </ul>
        </Card>
        <Card>
          <h2 className="font-medium">Studio notes</h2>
          {boot.aiRuns[0] ? <p className="mt-2 text-sm text-pretty whitespace-pre-wrap">{boot.aiRuns[0].output.slice(0, 500)}</p> : <p className="mt-2 text-sm text-muted">Recommendations show up after you generate them. Sociola will not invent performance stats.</p>}
        </Card>
        <Card>
          <h2 className="font-medium">Connections</h2>
          <p className="mt-2 text-sm text-muted">{boot.accounts.filter((account) => account.status === "sandbox").length} sandbox account{boot.accounts.length === 1 ? "" : "s"}. No live tokens are stored.</p>
        </Card>
        <Card>
          <h2 className="font-medium">Recent activity</h2>
          <ul className="mt-2 grid gap-2">
            {boot.audit.slice(0, 6).map((item) => (
              <li key={item.id} className="text-sm text-pretty"><span className="font-medium">{item.action}.</span> {item.detail}</li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

function PostLine({ post }: { post: Post }) {
  const { boot } = useWorkspace();
  return (
    <Link to="/app/compose" search={{ post: post.id }} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl px-1 py-1">
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{post.masterCaption.slice(0, 90) || "Untitled"}</span>
        <span className="text-xs text-muted">{formatWhen(post.scheduledAt, boot.org.timezone)}</span>
      </span>
      <StatusPill status={post.status} sample={post.isSample} />
    </Link>
  );
}

export function CalendarScreen() {
  const { boot, reload } = useWorkspace();
  const { busy, go } = useSaver();
  const [anchor, setAnchor] = useState(new Date().toISOString());
  const [selected, setSelected] = useState<string[]>([]);
  const [start, setStart] = useState("");
  const cells = monthCells(anchor, boot.org.timezone);
  const label = new Intl.DateTimeFormat("en-CA", { timeZone: boot.org.timezone, month: "long", year: "numeric" }).format(new Date(anchor));

  function postsOn(key: string) {
    return boot.posts.filter((post) => post.scheduledAt && dayKey(post.scheduledAt, boot.org.timezone) === key);
  }

  return (
    <div className="grid gap-5">
      <PageHeader
        kicker="Calendar"
        title={label}
        lede="Suggested windows are editorial defaults, not performance data. Drag a chip on a wide screen, or set a time on the row."
        action={
          <div className="flex gap-2">
            <Button variant="quiet" onClick={() => setAnchor(new Date(new Date(anchor).getTime() - 20 * 86400000).toISOString())}>Previous</Button>
            <Button variant="quiet" onClick={() => setAnchor(new Date(new Date(anchor).getTime() + 40 * 86400000).toISOString())}>Next</Button>
          </div>
        }
      />
      <div className="flex flex-wrap gap-2">
        <Button variant="quiet" disabled={busy} onClick={() => void go(() => run(() => sweepNow({ data: { orgId: boot.org.id } }), reload))}>Process due queue</Button>
        {can(boot.role, "schedule", boot.access) ? (
          <>
            <input className={`${controlClass} max-w-xs`} type="datetime-local" value={start} onChange={(event) => setStart(event.target.value)} aria-label="Bulk start" />
            <Button
              disabled={busy || selected.length === 0}
              onClick={() => void go(() => run(() => bulkSchedule({ data: { orgId: boot.org.id, postIds: selected, start } }), reload))}
            >
              Queue selected
            </Button>
          </>
        ) : null}
      </div>
      <div className="hidden gap-1 lg:grid lg:grid-cols-7">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => (
          <p key={day} className="px-2 text-xs font-medium text-muted">{day}</p>
        ))}
        {cells.map((cell) => (
          <div
            key={cell.key}
            className={`min-h-28 rounded-2xl border border-line p-2 ${cell.inMonth ? "bg-panel" : "opacity-50"}`}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              const postId = event.dataTransfer.getData("text/plain");
              if (!postId || !can(boot.role, "schedule", boot.access)) return;
              void run(() => reschedulePost({ data: { orgId: boot.org.id, postId, scheduledAt: `${cell.key}T09:00` } }), reload);
            }}
          >
            <p className="text-xs tabular-nums text-muted">{cell.key.slice(-2)}</p>
            {postsOn(cell.key).map((post) => (
              <Link
                key={post.id}
                to="/app/compose"
                search={{ post: post.id }}
                draggable
                onDragStart={(event) => event.dataTransfer.setData("text/plain", post.id)}
                className="mt-1 block truncate rounded-lg bg-chip px-2 py-1 text-xs"
              >
                {post.masterCaption.slice(0, 42) || "Untitled"}
              </Link>
            ))}
          </div>
        ))}
      </div>
      <Card className="grid gap-3">
        <h2 className="font-medium">Agenda</h2>
        {boot.posts.length === 0 ? <p className="text-sm text-muted">The queue is empty.</p> : null}
        {boot.posts.map((post) => (
          <div key={post.id} className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
            {can(boot.role, "schedule", boot.access) && ["draft", "approved", "changes_requested", "failed"].includes(post.status) ? (
              <input
                type="checkbox"
                className="size-4"
                checked={selected.includes(post.id)}
                onChange={(event) => setSelected((current) => event.target.checked ? [...current, post.id] : current.filter((id) => id !== post.id))}
                aria-label="Select post"
              />
            ) : null}
            <PostLine post={post} />
            {can(boot.role, "schedule", boot.access) && ["scheduled", "failed", "approved", "draft"].includes(post.status) ? (
              <input
                className={`${controlClass} max-w-xs`}
                type="datetime-local"
                aria-label="Move post"
                onChange={(event) => {
                  if (event.target.value) void run(() => reschedulePost({ data: { orgId: boot.org.id, postId: post.id, scheduledAt: event.target.value } }), reload);
                }}
              />
            ) : null}
          </div>
        ))}
      </Card>
    </div>
  );
}

export function ApprovalsScreen() {
  const { boot, reload } = useWorkspace();
  const { busy, go } = useSaver();
  const [comments, setComments] = useState<Record<string, string>>({});
  const waiting = boot.posts.filter((post) => post.status === "pending_approval");
  if (!can(boot.role, "approve", boot.access)) {
    return <Empty title="Approvals are limited" body="Your role can follow status on the calendar. An approver, manager, admin, or owner decides here." />;
  }
  return (
    <div className="grid gap-4">
      <PageHeader kicker="Review" title="Approvals" lede="Decisions are stored on the post. Rejection cancels it. Changes sends it back." />
      {waiting.length === 0 ? <Empty title="Nothing waiting" body="Submitted posts land here." /> : null}
      {waiting.map((post) => (
        <Card key={post.id} className="grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link to="/app/compose" search={{ post: post.id }} className="font-medium">{post.masterCaption.slice(0, 140) || "Untitled"}</Link>
            <StatusPill status={post.status} sample={post.isSample} />
          </div>
          <textarea className={`${controlClass} min-h-20 py-3`} value={comments[post.id] ?? ""} onChange={(event) => setComments((rows) => ({ ...rows, [post.id]: event.target.value }))} placeholder="Comment for the author" />
          <div className="flex flex-wrap gap-2">
            {(["approved", "changes", "rejected"] as const).map((decision) => (
              <Button
                key={decision}
                variant={decision === "rejected" ? "danger" : decision === "approved" ? "primary" : "quiet"}
                disabled={busy}
                onClick={() => void go(() => run(() => decideApproval({ data: { orgId: boot.org.id, postId: post.id, decision, comment: comments[post.id] ?? "" } }), reload))}
              >
                {decision === "approved" ? "Approve" : decision === "changes" ? "Request changes" : "Reject"}
              </Button>
            ))}
          </div>
        </Card>
      ))}
    </div>
  );
}

export function AnalyticsScreen() {
  const { boot } = useWorkspace();
  const rows = useMemo(() => {
    const map = new Map<string, number>();
    for (const post of boot.posts) map.set(post.status, (map.get(post.status) ?? 0) + 1);
    return [...map.entries()].map(([status, count]) => ({ name: STATUS_LABEL[status] ?? status, count }));
  }, [boot.posts]);
  const byDay = useMemo(() => {
    const map = new Map<string, number>();
    for (const post of boot.posts) {
      const key = dayKey(post.createdAt, boot.org.timezone).slice(5);
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return [...map.entries()].slice(-14).map(([name, count]) => ({ name, count }));
  }, [boot.posts, boot.org.timezone]);

  function download() {
    const lines = ["status,scheduled_at,sample,caption", ...boot.posts.map((post) => [post.status, post.scheduledAt ?? "", String(post.isSample), JSON.stringify(post.masterCaption)].join(","))];
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "sociola-posts.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="grid gap-5">
      <PageHeader
        kicker="Records"
        title="Analytics"
        lede="These charts count Sociola posts. Reach, impressions, and follower growth are unavailable until a network grants insights."
        action={<div className="flex gap-2"><Button variant="quiet" onClick={download}>Download CSV</Button><Button variant="quiet" onClick={() => window.print()}>Print</Button></div>}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 font-medium">By status</h2>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows}>
                <XAxis dataKey="name" stroke="var(--color-muted)" fontSize={11} interval={0} angle={-20} height={50} />
                <YAxis allowDecimals={false} stroke="var(--color-muted)" fontSize={11} />
                <Tooltip />
                <Bar dataKey="count" fill="var(--color-ink)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <h2 className="mb-3 font-medium">Posts opened by day</h2>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={byDay}>
                <XAxis dataKey="name" stroke="var(--color-muted)" fontSize={11} />
                <YAxis allowDecimals={false} stroke="var(--color-muted)" fontSize={11} />
                <Tooltip />
                <Bar dataKey="count" fill="var(--color-ink)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
      <Card className="grid gap-3">
        <h2 className="font-medium">Network insights</h2>
        {PROVIDERS.map((provider) => (
          <p key={provider.id} className="text-sm text-pretty"><span className="font-medium">{provider.label}.</span> Unavailable. {provider.insights}</p>
        ))}
      </Card>
    </div>
  );
}

export function StudioScreen() {
  const { boot, reload } = useWorkspace();
  const { busy, go } = useSaver();
  const [kind, setKind] = useState("captions");
  const [provider, setProvider] = useState("instagram");
  const [brandId, setBrandId] = useState(boot.brands[0]?.id ?? "");
  const [brief, setBrief] = useState("");
  const [output, setOutput] = useState("");
  const [imagePrompt, setImagePrompt] = useState("");
  const [weekBrief, setWeekBrief] = useState("");
  const [weekDrafts, setWeekDrafts] = useState<string[]>([]);
  return (
    <div className="grid gap-4">
      <PageHeader kicker="Assistant" title="Studio" lede="Drafts stay editable. The week agent saves drafts only. Nothing on this page is published." />
      {!boot.aiAvailable ? <Banner>AI is not available in this environment. Add GEMINI_API_KEY to turn Studio on.</Banner> : null}
      {boot.aiProvider === "gemini" ? <p className="text-sm text-muted">Drafts and images use Google Gemini. Nothing is published from this page.</p> : null}
      <Card className="grid gap-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Task">
            <select className={controlClass} value={kind} onChange={(event) => setKind(event.target.value)}>
              <option value="captions">Captions</option>
              <option value="rewrite">Rewrite</option>
              <option value="ideas">Ideas</option>
              <option value="hashtags">Hashtags</option>
              <option value="plan">Week outline</option>
              <option value="script">Short script</option>
            </select>
          </Field>
          <Field label="Network">
            <select className={controlClass} value={provider} onChange={(event) => setProvider(event.target.value)}>
              {PROVIDERS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </Field>
          <Field label="Brand voice">
            <select className={controlClass} value={brandId} onChange={(event) => setBrandId(event.target.value)}>
              {boot.brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Brief">
          <textarea className={`${controlClass} min-h-28 py-3`} value={brief} onChange={(event) => setBrief(event.target.value)} />
        </Field>
        <Button disabled={busy || !boot.aiAvailable} onClick={() => void go(async () => {
          const result = await generateCopy({ data: { orgId: boot.org.id, kind, brief, provider, brandId } });
          if (!result.ok) {
            const { toast } = await import("sonner");
            toast.error(result.error);
            return;
          }
          setOutput(result.text);
          await reload();
        })}>Generate draft</Button>
        <Field label="Editable output">
          <textarea className={`${controlClass} min-h-40 py-3`} value={output} onChange={(event) => setOutput(event.target.value)} />
        </Field>
        <p className="text-xs tabular-nums text-muted">AI requests this month: {boot.usage.ai} / {boot.plan.aiPerMonth}</p>
      </Card>
      <Card className="grid gap-3">
        <h2 className="font-medium">Draft agent</h2>
        <p className="text-sm text-muted">Reads the calendar, the selected brand, and library file names. Saves up to five drafts for the network above. It does not queue or publish them.</p>
        <Field label="Goal for the week">
          <textarea className={`${controlClass} min-h-24 py-3`} value={weekBrief} onChange={(event) => setWeekBrief(event.target.value)} placeholder="What should this week cover?" />
        </Field>
        <Button disabled={busy || !boot.aiAvailable || !can(boot.role, "write", boot.access)} onClick={() => void go(async () => {
          const result = await draftWeek({ data: { orgId: boot.org.id, brief: weekBrief, provider, brandId } });
          if (!result.ok) {
            toast.error(result.error);
            return;
          }
          setWeekDrafts(result.captions);
          toast.success(`${result.count} drafts saved. Nothing was queued.`);
          await reload();
        })}>Draft the week</Button>
        {weekDrafts.length > 0 ? (
          <ol className="grid list-decimal gap-2 pl-5 text-sm">
            {weekDrafts.map((caption) => <li key={caption}>{caption}</li>)}
          </ol>
        ) : null}
      </Card>
      <Card className="grid gap-3">
        <h2 className="font-medium">Image</h2>
        <p className="text-sm text-muted">One image per click, stored in the library for review. This uses the image allowance ({boot.usage.images} / {boot.plan.imagesPerMonth}).</p>
        <textarea className={`${controlClass} min-h-20 py-3`} value={imagePrompt} onChange={(event) => setImagePrompt(event.target.value)} placeholder="Describe the picture" />
        <Button variant="quiet" disabled={busy || !boot.aiAvailable} onClick={() => void go(() => run(() => generateImage({ data: { orgId: boot.org.id, prompt: imagePrompt } }), reload))}>Generate image</Button>
      </Card>
    </div>
  );
}

export function LibraryScreen() {
  const { boot, reload } = useWorkspace();
  const { busy, go } = useSaver();
  const media = useQuery({ queryKey: ["media", boot.org.id], queryFn: () => listMedia({ data: { orgId: boot.org.id } }) });
  const [folder, setFolder] = useState("Library");
  const [alt, setAlt] = useState("");
  const [license, setLicense] = useState("");
  const [query, setQuery] = useState("");
  const rows = (media.data ?? []).filter((item) => item.name.toLowerCase().includes(query.toLowerCase()) || item.folder.toLowerCase().includes(query.toLowerCase()));

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      const { toast } = await import("sonner");
      toast.error("Only images are stored. Video needs object storage, which is not connected.");
      return;
    }
    if (file.size > 900_000) {
      const { toast } = await import("sonner");
      toast.error("Keep images under about 900 KB.");
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.onerror = () => reject(new Error("Could not read that file."));
      reader.readAsDataURL(file);
    });
    const dims = await new Promise<{ width: number; height: number }>((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => resolve({ width: 0, height: 0 });
      img.src = dataUrl;
    });
    await go(() => run(() => saveMedia({
      data: {
        orgId: boot.org.id,
        name: file.name,
        mime: file.type,
        sizeBytes: file.size,
        width: dims.width || null,
        height: dims.height || null,
        alt,
        folder,
        tags: "",
        dataUrl,
        licenseNote: license,
        expiresOn: null,
      },
    }), reload));
  }

  return (
    <div className="grid gap-4">
      <PageHeader kicker="Assets" title="Library" lede="Images stay in the workspace. Video files are refused because object storage is not connected." />
      <Card className="grid gap-3 md:grid-cols-4">
        <Field label="Folder"><input className={controlClass} value={folder} onChange={(event) => setFolder(event.target.value)} /></Field>
        <Field label="Alt text"><input className={controlClass} value={alt} onChange={(event) => setAlt(event.target.value)} /></Field>
        <Field label="License note"><input className={controlClass} value={license} onChange={(event) => setLicense(event.target.value)} /></Field>
        <Field label="Upload">
          <input className={controlClass} type="file" accept="image/jpeg,image/png,image/webp,image/gif" disabled={busy || !can(boot.role, "write", boot.access)} onChange={(event) => void onFile(event.target.files?.[0])} />
        </Field>
      </Card>
      <input className={controlClass} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search files" aria-label="Search files" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((item) => (
          <Card key={item.id} className="grid gap-2">
            {item.dataUrl ? <img src={item.dataUrl} alt={item.alt || ""} className="h-40 w-full rounded-lg object-cover" /> : <div className="grid h-40 place-items-center rounded-lg bg-chip text-sm text-muted">No preview</div>}
            <p className="text-sm font-medium">{item.name}</p>
            <p className="text-xs text-muted">{item.folder} · {Math.ceil(item.sizeBytes / 1024)} KB {item.width ? `· ${item.width}×${item.height}` : ""}</p>
            {item.licenseNote ? <p className="text-xs text-muted">{item.licenseNote}</p> : null}
            {can(boot.role, "write", boot.access) ? <Button variant="danger" disabled={busy} onClick={() => void go(() => run(() => deleteMedia({ data: { orgId: boot.org.id, mediaId: item.id } }), reload))}>Remove</Button> : null}
          </Card>
        ))}
      </div>
      {rows.length === 0 ? <Empty title="Library is empty" body="Upload a JPEG, PNG, WebP, or GIF." /> : null}
    </div>
  );
}

export function InboxScreen() {
  const { boot, reload } = useWorkspace();
  const { busy, go } = useSaver();
  const [active, setActive] = useState<string | null>(boot.threads[0]?.id ?? null);
  const [author, setAuthor] = useState("");
  const [body, setBody] = useState("");
  const [provider, setProvider] = useState("instagram");
  const [note, setNote] = useState("");
  const [replyTitle, setReplyTitle] = useState("");
  const [replyBody, setReplyBody] = useState("");
  const thread = boot.threads.find((item) => item.id === active) ?? null;
  const messages = useQuery({
    queryKey: ["thread", boot.org.id, active],
    enabled: Boolean(active),
    queryFn: () => getThread({ data: { orgId: boot.org.id, threadId: active ?? "" } }),
  });
  return (
    <div className="grid gap-4">
      <PageHeader kicker="Inbox" title="Conversations" lede="Nothing here is fetched from a network. Log a message your team already has, or practice the workflow. Replies stay unsent." />
      <div className="grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <Card className="grid content-start gap-2">
          {boot.threads.map((item) => (
            <button key={item.id} type="button" className="rounded-lg px-2 py-2 text-left text-sm data-[on=true]:bg-chip" data-on={item.id === active} onClick={() => setActive(item.id)}>
              <span className="block font-medium">{item.author}</span>
              <span className="text-muted">{item.subject || item.status}{item.isSample ? " · Sample" : ""}</span>
            </button>
          ))}
          {boot.threads.length === 0 ? <p className="text-sm text-muted">No conversations.</p> : null}
        </Card>
        <div className="grid gap-3">
          {thread ? (
            <Card className="grid gap-3">
              <div className="flex flex-wrap gap-2">
                <span className="rounded-full bg-chip px-2.5 py-1 text-xs font-medium capitalize">{thread.status}{thread.isSample ? " · Sample" : ""}</span>
                <select className={`${controlClass} max-w-40`} value={thread.status} onChange={(event) => void run(() => updateThread({ data: { orgId: boot.org.id, threadId: thread.id, status: event.target.value, assigneeUserId: thread.assigneeUserId, labels: thread.labels } }), reload)}>
                  <option value="open">Open</option>
                  <option value="pending">Pending</option>
                  <option value="resolved">Resolved</option>
                </select>
                <select className={`${controlClass} max-w-48`} value={thread.assigneeUserId ?? ""} onChange={(event) => void run(() => updateThread({ data: { orgId: boot.org.id, threadId: thread.id, status: thread.status, assigneeUserId: event.target.value || null, labels: thread.labels } }), reload)}>
                  <option value="">Unassigned</option>
                  {boot.members.filter((member) => member.userId).map((member) => <option key={member.id} value={member.userId ?? ""}>{member.name}</option>)}
                </select>
              </div>
              {(messages.data ?? []).map((message) => (
                <p key={message.createdAt + message.body} className="text-sm text-pretty">
                  <span className="font-medium">{message.author}</span> · {message.direction === "outbound_unsent" ? "Not sent" : message.direction === "internal" ? "Internal" : "Logged"}
                  <span className="mt-1 block">{message.body}</span>
                </p>
              ))}
              <textarea className={`${controlClass} min-h-20 py-3`} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Internal note or unsent reply" />
              <div className="flex flex-wrap gap-2">
                <Button variant="quiet" disabled={busy} onClick={() => void go(() => run(() => addThreadMessage({ data: { orgId: boot.org.id, threadId: thread.id, body: note, direction: "internal" } }), reload).then(() => setNote("")))}>Save internal note</Button>
                <Button variant="quiet" disabled={busy} onClick={() => void go(() => run(() => addThreadMessage({ data: { orgId: boot.org.id, threadId: thread.id, body: note, direction: "outbound_unsent" } }), reload).then(() => setNote("")))}>Keep as unsent reply</Button>
              </div>
            </Card>
          ) : null}
          <Card className="grid gap-3">
            <h2 className="font-medium">Log a conversation</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Network">
                <select className={controlClass} value={provider} onChange={(event) => setProvider(event.target.value)}>
                  {PROVIDERS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                </select>
              </Field>
              <Field label="Author"><input className={controlClass} value={author} onChange={(event) => setAuthor(event.target.value)} /></Field>
            </div>
            <textarea className={`${controlClass} min-h-20 py-3`} value={body} onChange={(event) => setBody(event.target.value)} placeholder="What they wrote" />
            <Button disabled={busy || !can(boot.role, "write", boot.access)} onClick={() => void go(() => run(() => saveThread({ data: { orgId: boot.org.id, provider, author, subject: "", body, labels: "" } }), reload))}>Save log</Button>
          </Card>
          <Card className="grid gap-2">
            <h2 className="font-medium">Saved replies</h2>
            {boot.replies.map((reply) => (
              <div key={reply.id} className="flex items-start justify-between gap-2 text-sm">
                <button type="button" className="text-left" onClick={() => setNote(reply.body)}><span className="font-medium">{reply.title}.</span> {reply.body}</button>
                <Button variant="ghost" onClick={() => void run(() => deleteReply({ data: { orgId: boot.org.id, replyId: reply.id } }), reload)}>Remove</Button>
              </div>
            ))}
            <input className={controlClass} value={replyTitle} onChange={(event) => setReplyTitle(event.target.value)} placeholder="Reply title" />
            <textarea className={`${controlClass} min-h-16 py-3`} value={replyBody} onChange={(event) => setReplyBody(event.target.value)} placeholder="Reply text" />
            <Button variant="quiet" disabled={busy} onClick={() => void go(() => run(() => saveReply({ data: { orgId: boot.org.id, title: replyTitle, body: replyBody } }), reload))}>Save reply</Button>
          </Card>
        </div>
      </div>
    </div>
  );
}

export function CampaignsScreen() {
  const { boot, reload } = useWorkspace();
  const { busy, go } = useSaver();
  const [name, setName] = useState("");
  const [objective, setObjective] = useState("");
  const [kpiName, setKpiName] = useState("");
  const [kpiTarget, setKpiTarget] = useState("");
  const [kpiActual, setKpiActual] = useState("");
  const [budget, setBudget] = useState("0");
  return (
    <div className="grid gap-4">
      <PageHeader kicker="Campaigns" title="Work in market" lede="Budget and KPI fields are plans you type in. Actuals are manual. They are not imported from ad platforms." />
      <Card className="grid gap-3">
        <Field label="Name"><input className={controlClass} value={name} onChange={(event) => setName(event.target.value)} /></Field>
        <Field label="Objective"><input className={controlClass} value={objective} onChange={(event) => setObjective(event.target.value)} /></Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="KPI name"><input className={controlClass} value={kpiName} onChange={(event) => setKpiName(event.target.value)} /></Field>
          <Field label="Target"><input className={controlClass} value={kpiTarget} onChange={(event) => setKpiTarget(event.target.value)} /></Field>
          <Field label="Actual, manual"><input className={controlClass} value={kpiActual} onChange={(event) => setKpiActual(event.target.value)} /></Field>
        </div>
        <Field label="Planned budget, cents"><input className={controlClass} inputMode="numeric" value={budget} onChange={(event) => setBudget(event.target.value)} /></Field>
        <Button disabled={busy || !can(boot.role, "write", boot.access)} onClick={() => void go(() => run(() => saveCampaign({ data: { orgId: boot.org.id, name, objective, kpiName, kpiTarget, kpiActual, budgetCents: Number(budget) || 0, brandId: boot.brands[0]?.id ?? null, startsOn: null, endsOn: null, notes: "", status: "planned", audience: "" } }), reload))}>Add campaign</Button>
      </Card>
      {boot.campaigns.map((campaign) => (
        <Card key={campaign.id} className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-medium">{campaign.name}{campaign.isSample ? " · Sample" : ""}</h2>
            <Button variant="ghost" onClick={() => void run(() => deleteCampaign({ data: { orgId: boot.org.id, campaignId: campaign.id } }), reload)}>Remove</Button>
          </div>
          <p className="text-sm text-muted">{campaign.objective}</p>
          <p className="text-sm">KPI {campaign.kpiName || "n/a"} · target {campaign.kpiTarget || "n/a"} · actual {campaign.kpiActual || "not entered"} · budget {(campaign.budgetCents / 100).toFixed(2)}</p>
          <ul className="grid gap-1">
            {boot.posts.filter((post) => post.campaignId === campaign.id).map((post) => (
              <li key={post.id}><PostLine post={post} /></li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}

export function ListeningScreen() {
  const { boot, reload } = useWorkspace();
  const [keyword, setKeyword] = useState("");
  const [note, setNote] = useState("");
  return (
    <div className="grid gap-4">
      <PageHeader kicker="Listening" title="Keywords" lede="Collection is off. Sociola does not scrape networks or store public posts. A keyword here is only a reminder." />
      <Banner>No mentions, sentiment, or share of voice are available. Turning this on would require an authorized provider, and none is connected.</Banner>
      <Card className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <Field label="Keyword"><input className={controlClass} value={keyword} onChange={(event) => setKeyword(event.target.value)} /></Field>
        <Field label="Note"><input className={controlClass} value={note} onChange={(event) => setNote(event.target.value)} /></Field>
        <Button disabled={!can(boot.role, "write", boot.access)} onClick={() => void run(() => addListening({ data: { orgId: boot.org.id, keyword, note } }), reload)}>Save keyword</Button>
      </Card>
      {boot.listening.map((item) => (
        <Card key={item.id} className="flex items-center justify-between gap-3">
          <div>
            <p className="font-medium">{item.keyword}</p>
            <p className="text-sm text-muted">{item.note || "No results. Collection is off."}</p>
          </div>
          <Button variant="ghost" onClick={() => void run(() => deleteListening({ data: { orgId: boot.org.id, listenId: item.id } }), reload)}>Remove</Button>
        </Card>
      ))}
    </div>
  );
}

export function AutomationsScreen() {
  const { boot, reload } = useWorkspace();
  const [name, setName] = useState("");
  const [trigger, setTrigger] = useState("publish_failed");
  const allowed = can(boot.role, "automations", boot.access);
  return (
    <div className="grid gap-4">
      <PageHeader kicker="Automations" title="Notify the desk" lede="Rules notify owners, admins, and managers. They do not post, reply, or call a network. There is no loop: a notification does not trigger another rule." />
      {allowed ? (
        <Card className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field label="Name"><input className={controlClass} value={name} onChange={(event) => setName(event.target.value)} /></Field>
          <Field label="When">
            <select className={controlClass} value={trigger} onChange={(event) => setTrigger(event.target.value)}>
              <option value="approval_requested">A draft is submitted</option>
              <option value="approval_decided">An approval is decided</option>
              <option value="publish_failed">A failure is recorded</option>
              <option value="sandbox_recorded">A sandbox record is stored</option>
            </select>
          </Field>
          <Button onClick={() => void run(() => saveAutomation({ data: { orgId: boot.org.id, name, trigger } }), reload)}>Add rule</Button>
        </Card>
      ) : <Banner>Your role cannot edit automations.</Banner>}
      {boot.automations.map((rule) => (
        <Card key={rule.id} className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium">{rule.name}</p>
            <p className="text-sm text-muted">{rule.trigger} · {rule.enabled ? "On" : "Off"}</p>
          </div>
          <div className="flex gap-2">
            <Button variant="quiet" disabled={!allowed} onClick={() => void run(() => toggleAutomation({ data: { orgId: boot.org.id, automationId: rule.id, enabled: !rule.enabled } }), reload)}>{rule.enabled ? "Pause" : "Enable"}</Button>
            <Button variant="danger" disabled={!allowed} onClick={() => void run(() => deleteAutomation({ data: { orgId: boot.org.id, automationId: rule.id } }), reload)}>Remove</Button>
          </div>
        </Card>
      ))}
      <Card>
        <h2 className="font-medium">Runs</h2>
        {boot.runs.length === 0 ? <p className="mt-2 text-sm text-muted">No runs yet.</p> : null}
        <ul className="mt-2 grid gap-2">
          {boot.runs.map((item) => <li key={item.id} className="text-sm">{item.name}: {item.detail}</li>)}
        </ul>
      </Card>
    </div>
  );
}

export function AccountsScreen() {
  const { boot, reload } = useWorkspace();
  const { busy, go } = useSaver();
  const [provider, setProvider] = useState("instagram");
  const [handle, setHandle] = useState("");
  const [brandId, setBrandId] = useState(boot.brands[0]?.id ?? "");
  const [voice, setVoice] = useState("");
  const [brandName, setBrandName] = useState("");
  const [keys, setKeys] = useState<Record<string, boolean>>({});
  const [jobs, setJobs] = useState<Awaited<ReturnType<typeof listPublishJobs>>>([]);
  // The connect callback reports back in the address (?connected= or ?error=).
  const [notice] = useState(() => {
    const params = searchParams();
    const connected = params.get("connected");
    return params.get("error") || (connected ? `${providerById(connected)?.label ?? connected} is connected.` : "");
  });
  const orgId = boot.org.id;
  const loadJobs = useCallback(() => {
    void listPublishJobs({ data: { orgId } }).then(setJobs).catch(() => setJobs([]));
  }, [orgId]);
  useEffect(() => {
    void networkKeyStatus().then(setKeys).catch(() => setKeys({}));
    loadJobs();
  }, [loadJobs]);
  return (
    <div className="grid gap-4">
      <PageHeader kicker="Accounts" title="Networks" lede="Connect uses each network's own permission screen. The button stays off until that network's client id and secret are set on the server." />
      {notice ? <p className="rounded-lg border border-line bg-panel px-3 py-2 text-sm">{notice}</p> : null}
      <ul className="grid gap-3">
        {NETWORKS.map((network) => {
          const spec = providerById(network.id);
          const ready = keys[network.id] === true;
          const linked = boot.accounts.filter((account) => account.provider === network.id && account.status === "connected");
          return (
            <li key={network.id}>
              <Card>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-medium">{spec?.label}</h2>
                    <p className="mt-1 text-sm text-muted">{ready ? "App keys are set." : `Set ${network.clientIdEnv} and ${network.clientSecretEnv}.`}</p>
                    <p className="mt-1 text-xs text-muted">Redirect: {callbackPath(network.id)}</p>
                    <p className="mt-1 text-xs text-muted">{network.apiVersion}. Code reviewed {network.reviewedOn}. {network.textPublish ? "Text can be sent after a real connection." : "Publishing is blocked. This network needs a public file."}</p>
                  </div>
                  <Button
                    disabled={busy || !ready || !can(boot.role, "accounts", boot.access)}
                    onClick={() => void go(async () => {
                      try {
                        const result = await beginNetworkConnect({ data: { orgId: boot.org.id, provider: network.id } });
                        if (!result.ok) {
                          toast.error(result.error);
                          return;
                        }
                        window.location.assign(result.url);
                      } catch (error) {
                        toast.error(error instanceof Error ? error.message : "That did not work.");
                      }
                    })}
                  >
                    Connect
                  </Button>
                </div>
                {linked.length > 0 ? <p className="mt-2 text-sm">Connected: {linked.map((account) => `@${account.handle}`).join(", ")}</p> : null}
              </Card>
            </li>
          );
        })}
      </ul>
      <Card className="grid gap-3 md:grid-cols-4 md:items-end">
        <h2 className="font-medium md:col-span-4">Record a handle only</h2>
        <p className="text-sm text-muted md:col-span-4">This does not sign in to the network and does not post.</p>
        <Field label="Network">
          <select className={controlClass} value={provider} onChange={(event) => setProvider(event.target.value)}>
            {PROVIDERS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </Field>
        <Field label="Handle"><input className={controlClass} value={handle} onChange={(event) => setHandle(event.target.value)} /></Field>
        <Field label="Brand">
          <select className={controlClass} value={brandId} onChange={(event) => setBrandId(event.target.value)}>
            <option value="">None</option>
            {boot.brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
          </select>
        </Field>
        <Button disabled={busy || !can(boot.role, "accounts", boot.access)} onClick={() => void go(() => run(() => connectAccount({ data: { orgId: boot.org.id, provider, handle, displayName: handle, brandId: brandId || null } }), reload))}>Add sandbox account</Button>
      </Card>
      {boot.accounts.map((account) => {
        const spec = providerById(account.provider);
        return (
          <Card key={account.id}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-medium">{spec?.label} · @{account.handle}</h2>
              <span className="rounded-full bg-chip px-2.5 py-1 text-xs font-medium">{account.status === "connected" ? "Connected" : account.status === "sandbox" ? "Sandbox" : "Disconnected"}{account.isSample ? " · Sample" : ""}</span>
            </div>
            <p className="mt-2 text-sm text-pretty">{spec?.publish}</p>
            <p className="mt-1 text-sm text-pretty text-muted">{spec?.inbox}</p>
            {account.status !== "disconnected" && can(boot.role, "accounts", boot.access) ? (
              <Button className="mt-3" variant="quiet" onClick={() => void run(() => disconnectAccount({ data: { orgId: boot.org.id, accountId: account.id } }), reload)}>Disconnect</Button>
            ) : null}
          </Card>
        );
      })}
      <Card className="grid gap-3">
        <h2 className="font-medium">Publishing recovery</h2>
        <p className="text-sm text-pretty text-muted">Failed jobs can be retried. An unconfirmed job is not sent again unless you choose Send again. Closing it does not call the network.</p>
        {jobs.length === 0 ? <p className="text-sm text-muted">No jobs need attention.</p> : null}
        {jobs.map((job) => (
          <div key={job.id} className="border-t border-line pt-3 text-sm">
            <p className="font-medium">{providerById(job.provider)?.label ?? job.provider} · {job.state} · {job.attempts} tries</p>
            <p className="mt-1 text-pretty text-muted">{job.detail || "No detail."}</p>
            {can(boot.role, "schedule", boot.access) ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {job.state === "ambiguous" ? (
                  <Button variant="quiet" disabled={busy} onClick={() => void go(async () => { await run(() => recoverPublishJob({ data: { orgId: boot.org.id, jobId: job.id, action: "close" } }), reload); loadJobs(); })}>Close without sending</Button>
                ) : null}
                <Button variant="quiet" disabled={busy} onClick={() => void go(async () => { await run(() => recoverPublishJob({ data: { orgId: boot.org.id, jobId: job.id, action: "retry" } }), reload); loadJobs(); })}>Send again</Button>
              </div>
            ) : null}
          </div>
        ))}
      </Card>
      <Card className="grid gap-3">
        <h2 className="font-medium">Brands and voice</h2>
        {boot.brands.map((brand) => (
          <div key={brand.id} className="border-t border-line pt-3 text-sm">
            <p className="font-medium">{brand.name}{brand.isSample ? " · Sample" : ""}</p>
            <p className="text-muted">{brand.voice || "No voice notes yet."}</p>
            {can(boot.role, "org", boot.access) ? <Button className="mt-2" variant="ghost" onClick={() => void run(() => deleteBrand({ data: { orgId: boot.org.id, brandId: brand.id } }), reload)}>Remove brand</Button> : null}
          </div>
        ))}
        <div className="grid gap-3 sm:grid-cols-2">
          <input className={controlClass} value={brandName} onChange={(event) => setBrandName(event.target.value)} placeholder="Brand name" />
          <input className={controlClass} value={voice} onChange={(event) => setVoice(event.target.value)} placeholder="Voice" />
        </div>
        <Button variant="quiet" disabled={!can(boot.role, "write", boot.access)} onClick={() => void run(() => saveBrand({ data: { orgId: boot.org.id, name: brandName, voice, industry: "", audience: "", guidelines: "" } }), reload)}>Add brand</Button>
      </Card>
    </div>
  );
}

export function TeamScreen() {
  const { boot, reload } = useWorkspace();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("editor");
  const [templateName, setTemplateName] = useState("");
  const [templateBody, setTemplateBody] = useState("");
  const manage = can(boot.role, "members", boot.access);
  return (
    <div className="grid gap-4">
      <PageHeader kicker="Team" title="People" lede="An invited person gets an email. They join once they sign in or create an account with that address, which they confirm with an emailed code." />
      {manage ? (
        <Card className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Email"><input className={controlClass} type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="off" /></Field>
            <Field label="Role">
              <select className={controlClass} value={role} onChange={(event) => setRole(event.target.value)}>
                {["admin", "manager", "editor", "approver", "analyst"].map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </Field>
          </div>
          <Button onClick={() => void run(async () => {
            const result = await inviteMember({ data: { orgId: boot.org.id, email, role } });
            if (result.ok) setEmail("");
            return result;
          }, reload)}>Send invite</Button>
        </Card>
      ) : null}
      {boot.members.map((member) => (
        <Card key={member.id} className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium">{member.name}</p>
            <p className="text-sm text-muted">{member.email || "No email"} · {member.status}</p>
          </div>
          {manage && member.role !== "owner" ? (
            <div className="flex gap-2">
              <select className={controlClass} value={member.role} onChange={(event) => void run(() => setMemberRole({ data: { orgId: boot.org.id, memberId: member.id, role: event.target.value } }), reload)}>
                {["admin", "manager", "editor", "approver", "analyst"].map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
              <Button variant="danger" onClick={() => void run(() => removeMember({ data: { orgId: boot.org.id, memberId: member.id } }), reload)}>Remove</Button>
            </div>
          ) : <p className="text-sm">{member.role}</p>}
        </Card>
      ))}
      {manage ? (
        <Card className="grid gap-4">
          <h2 className="font-medium">Access</h2>
          <p className="text-sm text-muted">An owner or admin can turn these on or off for a manager, editor, approver, or analyst. Reading stays on. Owner and admin access is not changed here.</p>
          {ASSIGNABLE_ROLES.map((item) => (
            <div key={item} className="grid gap-2 border-t border-line pt-3">
              <p className="text-sm font-medium capitalize">{item}</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {ASSIGNABLE_ACCESS.map((permission) => (
                  <label key={permission} className="flex min-h-11 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={accessFor(item, boot.access).includes(permission)}
                      onChange={(event) => void run(() => saveRoleAccess({ data: { orgId: boot.org.id, role: item, permission, allowed: event.target.checked } }), reload)}
                    />
                    {permission === "write" ? "Create and edit" : permission === "approve" ? "Approve" : permission === "schedule" ? "Queue" : permission === "accounts" ? "Accounts" : "Automations"}
                  </label>
                ))}
              </div>
            </div>
          ))}
        </Card>
      ) : null}
      <Card className="grid gap-3">
        <h2 className="font-medium">Templates</h2>
        {boot.templates.map((template) => (
          <div key={template.id} className="flex items-start justify-between gap-2 text-sm">
            <p><span className="font-medium">{template.name}.</span> {template.body}</p>
            <Button variant="ghost" onClick={() => void run(() => deleteTemplate({ data: { orgId: boot.org.id, templateId: template.id } }), reload)}>Remove</Button>
          </div>
        ))}
        <input className={controlClass} value={templateName} onChange={(event) => setTemplateName(event.target.value)} placeholder="Template name" />
        <textarea className={`${controlClass} min-h-20 py-3`} value={templateBody} onChange={(event) => setTemplateBody(event.target.value)} placeholder="Reusable copy" />
        <Button variant="quiet" disabled={!can(boot.role, "write", boot.access)} onClick={() => void run(() => saveTemplate({ data: { orgId: boot.org.id, name: templateName, body: templateBody, providers: "" } }), reload)}>Save template</Button>
      </Card>
    </div>
  );
}

export function BillingScreen() {
  const { boot, reload } = useWorkspace();
  // Checkout sends the visitor back with ?billing=return or ?billing=cancel.
  const [notice] = useState(() => {
    const flag = searchParams().get("billing");
    if (flag === "return") return "Returned from checkout. The plan changes only after the provider confirms payment.";
    if (flag === "cancel") return "Checkout was canceled. The plan was not changed.";
    return "";
  });
  const state = useQuery({ queryKey: ["billing", boot.org.id], queryFn: () => billingState({ data: { orgId: boot.org.id } }) });
  const paid = state.data?.status === "active";
  async function pay(plan: string, provider: "stripe" | "paypal") {
    const result = await startBillingCheckout({ data: { orgId: boot.org.id, plan, provider } });
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    if (result.url) window.location.assign(result.url);
  }
  const plan = planById(boot.org.plan);
  return (
    <div className="grid gap-4">
      <PageHeader kicker="Plan" title="Billing" lede="Stripe is the subscription. PayPal is a second way to pay and cannot replace an active Stripe subscription. The plan changes only after the provider confirms payment." />
      <Banner>Current plan: {plan.label}. {state.data?.provider ? `${state.data.provider} ${state.data.status || "not confirmed"}.` : "No payment provider is confirmed."} Queued posts {boot.usage.posts}/{plan.postsPerMonth}. AI {boot.usage.ai}/{plan.aiPerMonth}. Images {boot.usage.images}/{plan.imagesPerMonth}.</Banner>
      {notice ? <p className="text-sm text-muted">{notice}</p> : null}
      {state.data && !state.data.stripeReady ? <p className="text-sm text-muted">Stripe is off until STRIPE_SECRET_KEY, STRIPE_PRICE_STUDIO, and STRIPE_PRICE_AGENCY are set. STRIPE_PRICE_INFLUENCER turns on the Influencer plan. The webhook path is /api/billing/stripe and needs STRIPE_WEBHOOK_SECRET.</p> : null}
      {state.data && !state.data.paypalReady ? <p className="text-sm text-muted">PayPal is off until PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, PAYPAL_PLAN_STUDIO, and PAYPAL_PLAN_AGENCY are set. PAYPAL_PLAN_INFLUENCER turns on the Influencer plan. The webhook path is /api/billing/paypal and needs PAYPAL_WEBHOOK_ID.</p> : null}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Object.values(PLANS).map((item) => (
          <Card key={item.id} className={item.id === boot.org.plan ? "border-ink" : ""}>
            <h2 className="font-display text-3xl">{item.label}</h2>
            <p className="text-sm text-muted">{item.priceLabel}</p>
            <ul className="mt-3 grid gap-1 text-sm">
              <li>{item.brands} brands</li>
              <li>{item.accounts} sandbox accounts</li>
              <li>{item.postsPerMonth} queued posts / month</li>
              <li>{item.members === 1 ? "1 person" : `${item.members} people`}</li>
              <li>{item.aiPerMonth} AI drafts / month</li>
            </ul>
            {boot.role === "owner" && item.id === "trial" ? (
              <Button className="mt-4" variant="quiet" disabled={paid} onClick={() => void run(() => setPlan({ data: { orgId: boot.org.id, plan: "trial" } }), reload)}>
                {paid ? "Cancel the paid plan first" : item.id === boot.org.plan ? "Current" : "Use Trial"}
              </Button>
            ) : null}
            {boot.role === "owner" && item.id !== "trial" ? (
              <div className="mt-4 flex flex-wrap gap-2">
                <Button disabled={!state.data?.stripeReady} onClick={() => void pay(item.id, "stripe")}>Pay with Stripe</Button>
                <Button variant="quiet" disabled={!state.data?.paypalReady || (paid && state.data?.provider === "stripe")} onClick={() => void pay(item.id, "paypal")}>Pay with PayPal</Button>
              </div>
            ) : null}
          </Card>
        ))}
      </div>
    </div>
  );
}

export function SettingsScreen() {
  const { boot, reload, chooseOrg } = useWorkspace();
  const { busy, go } = useSaver();
  const [name, setName] = useState(boot.org.name);
  const [timezone, setTimezone] = useState(boot.org.timezone);
  const [approval, setApproval] = useState(boot.org.requireApproval);
  const [confirm, setConfirm] = useState("");
  const [workspace, setWorkspace] = useState("");
  const [slackUrl, setSlackUrl] = useState("");
  const [teamsUrl, setTeamsUrl] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [nextPassword, setNextPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const hasSample = boot.brands.some((brand) => brand.isSample);
  return (
    <div className="grid gap-4">
      <PageHeader kicker="Settings" title="Workspace" lede="Times are stored in UTC and shown in the zone you pick. Approval rules are enforced on the server." />
      {boot.platformRole ? (
        <Card>
          <h2 className="font-medium">Platform console</h2>
          <p className="mt-1 text-sm text-muted">Roles, support access, switches, and the audit log are enforced on the server.</p>
          <Link to="/app/platform" className="mt-3 inline-flex min-h-11 items-center text-sm font-medium">Open console</Link>
        </Card>
      ) : null}
      <Card className="grid gap-3">
        <Field label="Name"><input className={controlClass} value={name} onChange={(event) => setName(event.target.value)} /></Field>
        <Field label="Time zone">
          <select className={controlClass} value={timezone} onChange={(event) => setTimezone(event.target.value)}>
            {TIMEZONES.map((zone) => <option key={zone} value={zone}>{zone}</option>)}
          </select>
        </Field>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={approval} onChange={(event) => setApproval(event.target.checked)} />
          Require approval before managers queue a post
        </label>
        <Button disabled={!can(boot.role, "org", boot.access) || busy} onClick={() => void go(() => run(() => updateOrg({ data: { orgId: boot.org.id, name, timezone, requireApproval: approval } }), reload))}>Save workspace</Button>
      </Card>
      <Card className="grid gap-3">
        <h2 className="font-medium">Your password</h2>
        <p className="text-sm text-muted">This changes the password for the person signed in now. It does not change anyone else's.</p>
        <Field label="Current password"><input className={controlClass} type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} autoComplete="current-password" /></Field>
        <Field label="New password"><input className={controlClass} type="password" value={nextPassword} onChange={(event) => setNextPassword(event.target.value)} autoComplete="new-password" /></Field>
        <Field label="Confirm new password"><input className={controlClass} type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" /></Field>
        <p className="text-xs text-pretty text-muted">At least 8 characters, one uppercase letter, one number, and one symbol.</p>
        <Button disabled={busy} onClick={() => void go(async () => {
          if (nextPassword !== confirmPassword) {
            toast.error("Those passwords do not match.");
            return;
          }
          const weak = passwordProblem(nextPassword);
          if (weak) {
            toast.error(weak);
            return;
          }
          const result = await authClient.changePassword({ currentPassword, newPassword: nextPassword, revokeOtherSessions: true });
          if (result.error) {
            toast.error(result.error.message || "Could not update the password.");
            return;
          }
          setCurrentPassword("");
          setNextPassword("");
          setConfirmPassword("");
          toast.success("Password updated");
        })}>Update password</Button>
      </Card>
      <Card className="grid gap-3">
        <h2 className="font-medium">Slack and Teams</h2>
        <p className="text-sm text-muted">Notices only. A post waiting for approval, a queued post that failed, or drafts the agent saved. Nothing is published to a social network from here. The webhook is stored for this workspace and is not shown again.</p>
        <Field label="Slack incoming webhook">
          <input className={controlClass} value={slackUrl} onChange={(event) => setSlackUrl(event.target.value)} placeholder={boot.chats.slack ? "Slack is connected. Paste a new URL to replace it." : "https://hooks.slack.com/services/…"} autoComplete="off" />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!can(boot.role, "org", boot.access) || busy} onClick={() => void go(async () => {
            const result = await run(() => saveChatHook({ data: { orgId: boot.org.id, provider: "slack", url: slackUrl } }), reload);
            if (result.ok) setSlackUrl("");
          })}>Save Slack</Button>
          {boot.chats.slack ? <Button variant="quiet" disabled={!can(boot.role, "org", boot.access) || busy} onClick={() => void go(() => run(() => testChatHook({ data: { orgId: boot.org.id, provider: "slack" } }), reload))}>Send test</Button> : null}
          {boot.chats.slack ? <Button variant="danger" disabled={!can(boot.role, "org", boot.access) || busy} onClick={() => void go(() => run(() => saveChatHook({ data: { orgId: boot.org.id, provider: "slack", url: "" } }), reload))}>Remove</Button> : null}
        </div>
        <Field label="Teams incoming webhook">
          <input className={controlClass} value={teamsUrl} onChange={(event) => setTeamsUrl(event.target.value)} placeholder={boot.chats.teams ? "Teams is connected. Paste a new URL to replace it." : "https://….webhook.office.com/…"} autoComplete="off" />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!can(boot.role, "org", boot.access) || busy} onClick={() => void go(async () => {
            const result = await run(() => saveChatHook({ data: { orgId: boot.org.id, provider: "teams", url: teamsUrl } }), reload);
            if (result.ok) setTeamsUrl("");
          })}>Save Teams</Button>
          {boot.chats.teams ? <Button variant="quiet" disabled={!can(boot.role, "org", boot.access) || busy} onClick={() => void go(() => run(() => testChatHook({ data: { orgId: boot.org.id, provider: "teams" } }), reload))}>Send test</Button> : null}
          {boot.chats.teams ? <Button variant="danger" disabled={!can(boot.role, "org", boot.access) || busy} onClick={() => void go(() => run(() => saveChatHook({ data: { orgId: boot.org.id, provider: "teams", url: "" } }), reload))}>Remove</Button> : null}
        </div>
      </Card>
      <Card className="grid gap-3">
        <h2 className="font-medium">Another workspace</h2>
        <div className="flex flex-wrap gap-2">
          <input className={`${controlClass} max-w-xs`} value={workspace} onChange={(event) => setWorkspace(event.target.value)} placeholder="Name" />
          <Button variant="quiet" onClick={() => void go(async () => {
            const result = await run(() => createOrg({ data: { name: workspace } }), reload);
            if (result.ok && "id" in result && result.id) chooseOrg(result.id);
          })}>Create</Button>
        </div>
      </Card>
      <Card className="grid gap-2">
        <h2 className="font-medium">Sample content</h2>
        <p className="text-sm text-muted">Sample posts are labeled and can be removed without touching the rest of the workspace.</p>
        <div className="flex gap-2">
          {!hasSample ? <Button variant="quiet" disabled={!can(boot.role, "write", boot.access)} onClick={() => void run(() => loadSample({ data: { orgId: boot.org.id } }), reload)}>Load sample</Button> : null}
          {hasSample ? <Button variant="danger" disabled={!can(boot.role, "write", boot.access)} onClick={() => void run(() => purgeSample({ data: { orgId: boot.org.id } }), reload)}>Remove sample</Button> : null}
        </div>
      </Card>
      {boot.role === "owner" ? (
        <Card className="grid gap-3">
          <h2 className="font-medium">{boot.org.suspended ? "Resume workspace" : "Pause workspace"}</h2>
          <p className="text-sm text-muted">Pausing blocks edits and the queue. Reading still works.</p>
          <Button variant="quiet" onClick={() => void run(() => setSuspended({ data: { orgId: boot.org.id, suspended: !boot.org.suspended } }), reload)}>{boot.org.suspended ? "Resume" : "Pause"}</Button>
          <h2 className="font-medium">Download a copy</h2>
          <p className="text-sm text-muted">Posts, brands, and people. Network tokens and passwords are left out.</p>
          <Button variant="quiet" onClick={() => void go(async () => {
            const data = await exportWorkspace({ data: { orgId: boot.org.id } });
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = "sociola-workspace.json";
            link.click();
            URL.revokeObjectURL(url);
          })}>Download workspace data</Button>
          <h2 className="font-medium">Delete workspace</h2>
          <p className="text-sm text-muted">Type {boot.org.name} to remove this workspace and its records.</p>
          <input className={controlClass} value={confirm} onChange={(event) => setConfirm(event.target.value)} />
          <Button variant="danger" onClick={() => void go(async () => {
            const result = await run(() => deleteOrg({ data: { orgId: boot.org.id, confirm } }), reload);
            if (result.ok) chooseOrg(null);
          })}>Delete workspace</Button>
        </Card>
      ) : null}
      <Card>
        <h2 className="font-medium">Activity</h2>
        <ul className="mt-3 grid gap-2">
          {boot.audit.map((item) => (
            <li key={item.id} className="text-sm text-pretty"><span className="tabular-nums text-muted">{formatWhen(item.createdAt, boot.org.timezone)}</span> · {item.action} · {item.detail}</li>
          ))}
        </ul>
      </Card>
      <Card className="grid gap-2 text-sm text-pretty text-muted">
        <h2 className="font-medium text-ink">What this workspace does not do</h2>
        <p>Live OAuth for Instagram, Facebook, LinkedIn, TikTok, YouTube, Pinterest, X, Threads, and Google Business is not configured. Sign-in with X only identifies you. It cannot publish.</p>
        <p>The queue stores one job per post, network, and time. A sent job is not sent again. If the network does not confirm the result, the job stays unconfirmed until a person chooses to send it again or close it. This is not a separate worker process.</p>
        <p>Stripe is not connected. Plan changes are entitlements only.</p>
        <p>Privacy obligations, including PIPEDA, need a lawyer before commercial use. This product does not claim compliance. Deleting a workspace removes its rows. Disconnecting an account does not call a provider, because no token exists to revoke.</p>
      </Card>
    </div>
  );
}
