export const ROLES = ["owner", "admin", "manager", "editor", "approver", "analyst"] as const;
export type Role = (typeof ROLES)[number];

export type Permission =
  | "read"
  | "write"
  | "approve"
  | "schedule"
  | "accounts"
  | "members"
  | "billing"
  | "automations"
  | "unsuspend"
  | "org";

const MATRIX: Record<Role, Permission[]> = {
  owner: ["read", "write", "approve", "schedule", "accounts", "members", "billing", "automations", "unsuspend", "org"],
  admin: ["read", "write", "approve", "schedule", "accounts", "members", "automations", "org"],
  manager: ["read", "write", "approve", "schedule", "accounts", "automations"],
  editor: ["read", "write"],
  approver: ["read", "approve"],
  analyst: ["read"],
};

export const ASSIGNABLE_ROLES = ["manager", "editor", "approver", "analyst"] as const;
export const ASSIGNABLE_ACCESS = ["write", "approve", "schedule", "accounts", "automations"] as const;

export type AccessGrant = { role: string; permission: string; allowed: boolean };

export function isAssignableRole(value: string): value is (typeof ASSIGNABLE_ROLES)[number] {
  return (ASSIGNABLE_ROLES as readonly string[]).includes(value);
}

export function isAssignableAccess(value: string): value is (typeof ASSIGNABLE_ACCESS)[number] {
  return (ASSIGNABLE_ACCESS as readonly string[]).includes(value);
}

export function accessFor(role: string, grants: AccessGrant[] = []): Permission[] {
  if (!isRole(role)) return [];
  const allowed = new Set<Permission>(MATRIX[role]);
  if (isAssignableRole(role)) {
    for (const grant of grants) {
      if (grant.role !== role || !isAssignableAccess(grant.permission)) continue;
      if (grant.allowed) allowed.add(grant.permission);
      else allowed.delete(grant.permission);
    }
  }
  allowed.add("read");
  return [...allowed];
}

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

export function can(role: string, permission: Permission, grants: AccessGrant[] = []): boolean {
  return accessFor(role, grants).includes(permission);
}

/** Plan ids from smallest to largest; the order plans are shown in. */
export const PLAN_IDS = ["trial", "influencer", "studio", "agency"] as const;
export type PlanId = (typeof PLAN_IDS)[number];

export function isPlanId(value: string): value is PlanId {
  return (PLAN_IDS as readonly string[]).includes(value);
}

export type PlanLimits = {
  id: PlanId;
  label: string;
  priceLabel: string;
  brands: number;
  accounts: number;
  postsPerMonth: number;
  aiPerMonth: number;
  imagesPerMonth: number;
  members: number;
  mediaBytes: number;
};

export const PLANS: Record<PlanId, PlanLimits> = {
  trial: {
    id: "trial",
    label: "Trial",
    priceLabel: "Evaluation",
    brands: 2,
    accounts: 4,
    postsPerMonth: 30,
    aiPerMonth: 25,
    imagesPerMonth: 3,
    members: 3,
    mediaBytes: 8_000_000,
  },
  influencer: {
    id: "influencer",
    label: "Influencer",
    priceLabel: "Evaluation tier",
    brands: 3,
    accounts: 8,
    postsPerMonth: 100,
    aiPerMonth: 75,
    imagesPerMonth: 8,
    members: 1,
    mediaBytes: 20_000_000,
  },
  studio: {
    id: "studio",
    label: "Studio",
    priceLabel: "Evaluation tier",
    brands: 8,
    accounts: 20,
    postsPerMonth: 300,
    aiPerMonth: 200,
    imagesPerMonth: 20,
    members: 12,
    mediaBytes: 40_000_000,
  },
  agency: {
    id: "agency",
    label: "Agency",
    priceLabel: "Evaluation tier",
    brands: 30,
    accounts: 80,
    postsPerMonth: 2000,
    aiPerMonth: 800,
    imagesPerMonth: 40,
    members: 50,
    mediaBytes: 80_000_000,
  },
};

export function planById(id: string): PlanLimits {
  if (isPlanId(id)) return PLANS[id];
  return PLANS.trial;
}

export type ProviderId =
  | "instagram"
  | "facebook"
  | "linkedin"
  | "tiktok"
  | "youtube"
  | "pinterest"
  | "x"
  | "threads"
  | "google_business";

export type ProviderSpec = {
  id: ProviderId;
  label: string;
  captionMax: number;
  captionWarn: number | null;
  titleMax: number;
  needsTitle: boolean;
  hashtagMax: number | null;
  textOnly: boolean;
  needsMedia: boolean;
  needsVideo: boolean;
  publish: string;
  inbox: string;
  insights: string;
};

export const PROVIDERS: ProviderSpec[] = [
  {
    id: "instagram",
    label: "Instagram",
    captionMax: 2200,
    captionWarn: null,
    titleMax: 0,
    needsTitle: false,
    hashtagMax: 30,
    textOnly: false,
    needsMedia: true,
    needsVideo: false,
    publish: "Meta Content Publishing needs a professional account and app review. No app is connected.",
    inbox: "Comment access needs Instagram comment permissions. No app is connected.",
    insights: "instagram_manage_insights is not authorized.",
  },
  {
    id: "facebook",
    label: "Facebook",
    captionMax: 63206,
    captionWarn: 5000,
    titleMax: 0,
    needsTitle: false,
    hashtagMax: null,
    textOnly: true,
    needsMedia: false,
    needsVideo: false,
    publish: "Pages API publishing needs a Meta app and Page task access. No app is connected.",
    inbox: "Page comments and messages need pages_read_engagement. No app is connected.",
    insights: "Page insights are not authorized.",
  },
  {
    id: "linkedin",
    label: "LinkedIn",
    captionMax: 3000,
    captionWarn: null,
    titleMax: 0,
    needsTitle: false,
    hashtagMax: null,
    textOnly: true,
    needsMedia: false,
    needsVideo: false,
    publish: "Share API needs an approved LinkedIn app and w_member_social or organization posts. No app is connected.",
    inbox: "LinkedIn comment ingestion is not connected.",
    insights: "Organization share statistics are not authorized.",
  },
  {
    id: "tiktok",
    label: "TikTok",
    captionMax: 2200,
    captionWarn: null,
    titleMax: 0,
    needsTitle: false,
    hashtagMax: null,
    textOnly: false,
    needsMedia: true,
    needsVideo: true,
    publish: "Content Posting API needs an audited TikTok app. Video files are not stored here.",
    inbox: "TikTok comment APIs are not connected.",
    insights: "TikTok analytics scopes are not authorized.",
  },
  {
    id: "youtube",
    label: "YouTube",
    captionMax: 5000,
    captionWarn: null,
    titleMax: 100,
    needsTitle: true,
    hashtagMax: null,
    textOnly: false,
    needsMedia: true,
    needsVideo: true,
    publish: "YouTube Data API uploads need OAuth and a video file. Video storage is not connected.",
    inbox: "Comment threads are not connected.",
    insights: "YouTube Analytics API is not authorized.",
  },
  {
    id: "pinterest",
    label: "Pinterest",
    captionMax: 500,
    captionWarn: null,
    titleMax: 100,
    needsTitle: true,
    hashtagMax: null,
    textOnly: false,
    needsMedia: true,
    needsVideo: false,
    publish: "Pinterest pin creation needs an approved app. No app is connected.",
    inbox: "Pinterest does not offer a unified inbox here.",
    insights: "Pinterest analytics are not authorized.",
  },
  {
    id: "x",
    label: "X",
    captionMax: 25000,
    captionWarn: 280,
    titleMax: 0,
    needsTitle: false,
    hashtagMax: null,
    textOnly: true,
    needsMedia: false,
    needsVideo: false,
    publish: "Posting needs the X API with a paid write tier. Sign-in with X is identity only and cannot post.",
    inbox: "Mentions and direct messages are not connected.",
    insights: "Post metrics are not authorized.",
  },
  {
    id: "threads",
    label: "Threads",
    captionMax: 500,
    captionWarn: null,
    titleMax: 0,
    needsTitle: false,
    hashtagMax: null,
    textOnly: true,
    needsMedia: false,
    needsVideo: false,
    publish: "Threads publishing needs a Meta app and threads_content_publish. No app is connected.",
    inbox: "Threads replies are not connected.",
    insights: "Threads insights are not authorized.",
  },
  {
    id: "google_business",
    label: "Google Business",
    captionMax: 1500,
    captionWarn: null,
    titleMax: 0,
    needsTitle: false,
    hashtagMax: null,
    textOnly: true,
    needsMedia: false,
    needsVideo: false,
    publish: "Business Profile local posts need a Google Cloud OAuth client. No client is connected.",
    inbox: "Reviews and questions are not connected.",
    insights: "Performance metrics are not authorized.",
  },
];

export function providerById(id: string): ProviderSpec | undefined {
  return PROVIDERS.find((item) => item.id === id);
}

export type MediaFact = { mime: string; width: number | null; height: number | null };

export type Review = { errors: string[]; warnings: string[] };

function hashtags(caption: string): number {
  return caption.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0;
}

export function reviewVariant(input: {
  provider: string;
  caption: string;
  title: string;
  altText: string;
  media: MediaFact[];
  forPublish: boolean;
}): Review {
  const spec = providerById(input.provider);
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!spec) {
    errors.push("Unknown network.");
    return { errors, warnings };
  }
  const caption = input.caption.trim();
  const title = input.title.trim();
  if (caption.length > spec.captionMax) {
    errors.push(`${spec.label} allows ${spec.captionMax} characters. This caption has ${caption.length}.`);
  } else if (spec.captionWarn && caption.length > spec.captionWarn) {
    warnings.push(
      `${spec.label} is over ${spec.captionWarn} characters. Standard accounts may reject it. This connection does not know the account tier.`,
    );
  }
  if (spec.needsTitle && !title) errors.push(`${spec.label} needs a title.`);
  if (title && spec.titleMax && title.length > spec.titleMax) {
    errors.push(`${spec.label} titles allow ${spec.titleMax} characters.`);
  }
  if (spec.hashtagMax && hashtags(caption) > spec.hashtagMax) {
    errors.push(`${spec.label} allows ${spec.hashtagMax} hashtags.`);
  }
  if (!caption && !title) errors.push(`${spec.label} needs copy.`);
  const images = input.media.filter((item) => item.mime.startsWith("image/"));
  if (input.forPublish && (spec.needsMedia || spec.needsVideo)) {
    errors.push(`${spec.label} cannot be published from this workspace. Files stay private, so the network cannot fetch them. Save a draft instead.`);
  }
  if (input.forPublish && spec.needsVideo) {
    errors.push(`${spec.label} needs a video file. Video storage is not connected, so this cannot be queued.`);
  } else if (spec.needsVideo) {
    warnings.push(`${spec.label} publishing needs a video. Video bytes are not stored in this workspace.`);
  }
  if (input.forPublish && spec.needsMedia && !spec.needsVideo && images.length === 0) {
    errors.push(`${spec.label} needs an image from the library before it can be queued.`);
  } else if (spec.needsMedia && !spec.needsVideo && images.length === 0) {
    warnings.push(`${spec.label} feed posts usually include an image.`);
  }
  if (images.length > 10) errors.push("Use 10 images or fewer on one variant.");
  if (images.length > 0 && !input.altText.trim() && (spec.id === "instagram" || spec.id === "facebook")) {
    warnings.push(`Add alternative text for ${spec.label}.`);
  }
  for (const image of images) {
    if (!image.width || !image.height) continue;
    const ratio = image.width / image.height;
    if (spec.id === "instagram" && (ratio < 0.75 || ratio > 1.91)) {
      warnings.push("Instagram feed prefers ratios between 4:5 and 1.91:1.");
    }
    if (spec.id === "pinterest" && ratio > 0.8) {
      warnings.push("Pinterest prefers a tall image, around 2:3.");
    }
  }
  return { errors, warnings };
}

export const TIMEZONES = [
  "America/Toronto",
  "America/Vancouver",
  "America/Edmonton",
  "America/Winnipeg",
  "America/Halifax",
  "America/St_Johns",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Sao_Paulo",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Africa/Lagos",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
  "Pacific/Auckland",
  "UTC",
];

export function zoneOffsetMs(date: Date, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const parts = Object.fromEntries(
    dtf.formatToParts(date).filter((part) => part.type !== "literal").map((part) => [part.type, part.value]),
  );
  let hour = Number(parts.hour);
  if (hour === 24) hour = 0;
  const asUTC = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    hour,
    Number(parts.minute),
    Number(parts.second),
  );
  return asUTC - date.getTime();
}

export function zonedLocalToIso(local: string, timeZone: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local);
  if (!match) throw new Error("Enter a date and time.");
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  let utc = Date.UTC(year, month - 1, day, hour, minute);
  for (let pass = 0; pass < 2; pass += 1) {
    utc = Date.UTC(year, month - 1, day, hour, minute) - zoneOffsetMs(new Date(utc), timeZone);
  }
  return new Date(utc).toISOString();
}

export function dayKey(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

export function formatWhen(iso: string | null, timeZone: string): string {
  if (!iso) return "Unscheduled";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function suggestSlots(fromIso: string, timeZone: string, count: number): string[] {
  const start = new Date(fromIso).getTime();
  const out: string[] = [];
  const hours = [
    ["09", "00"],
    ["12", "30"],
    ["17", "30"],
  ];
  for (let day = 0; day < 28 && out.length < count; day += 1) {
    const probe = new Date(start + day * 86_400_000);
    const weekday = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(probe);
    if (weekday === "Sat" || weekday === "Sun") continue;
    const key = dayKey(probe.toISOString(), timeZone);
    for (const [hour, minute] of hours) {
      if (out.length >= count) break;
      const iso = zonedLocalToIso(`${key}T${hour}:${minute}`, timeZone);
      if (new Date(iso).getTime() >= start - 60_000) out.push(iso);
    }
  }
  return out;
}

function shiftDateKey(key: string, days: number): string {
  const [year, month, day] = key.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return next.toISOString().slice(0, 10);
}

export function monthCells(anchorIso: string, timeZone: string): { key: string; inMonth: boolean }[] {
  const key = dayKey(anchorIso, timeZone);
  const [year, month] = key.split("-").map(Number);
  const monthStart = `${year}-${String(month).padStart(2, "0")}-01`;
  const noon = zonedLocalToIso(`${monthStart}T12:00`, timeZone);
  const label = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(new Date(noon));
  const mondayIndex: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
  const lead = mondayIndex[label] ?? 0;
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: { key: string; inMonth: boolean }[] = [];
  for (let i = lead; i > 0; i -= 1) cells.push({ key: shiftDateKey(monthStart, -i), inMonth: false });
  for (let day = 1; day <= days; day += 1) {
    cells.push({ key: shiftDateKey(monthStart, day - 1), inMonth: true });
  }
  while (cells.length % 7 !== 0) {
    cells.push({ key: shiftDateKey(monthStart, cells.length - lead), inMonth: false });
  }
  return cells;
}

export const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  pending_approval: "Needs approval",
  changes_requested: "Changes requested",
  approved: "Approved",
  scheduled: "Scheduled",
  sandbox_recorded: "Sandbox record",
  published: "Published",
  failed: "Failed",
  ambiguous: "Unconfirmed",
  dead: "Needs recovery",
  retried: "Retried",
  closed: "Closed",
  cancelled: "Cancelled",
};

export function periodKey(date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

export function within(used: number, limit: number, label: string): string | null {
  if (used >= limit) return `${label} limit reached (${limit} on this plan).`;
  return null;
}
