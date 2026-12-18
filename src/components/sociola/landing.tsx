import { useEffect, useState, useSyncExternalStore } from "react";
import { getRouteApi, Link } from "@tanstack/react-router";
import {
  CalendarDays,
  CheckCheck,
  Flag,
  Image,
  PenLine,
  Users,
} from "lucide-react";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { PLANS, PROVIDERS } from "@/lib/sociola/domain";
import { Logo } from "@/components/sociola/ui";
import { ThemeToggle } from "@/components/sociola/theme";

const landingRoute = getRouteApi("/");

const features = [
  {
    icon: PenLine,
    title: "One draft, many networks",
    body: "Write once. Sociola checks caption length, titles, hashtags, and whether a network needs a photo or a video.",
  },
  {
    icon: CalendarDays,
    title: "Calendar and queue",
    body: "Place posts on a calendar, then keep a queue of what is due. The desk records the work in your workspace.",
  },
  {
    icon: CheckCheck,
    title: "Approvals before it moves",
    body: "Editors draft. Approvers sign off. A workspace can require approval before anything is scheduled.",
  },
  {
    icon: Users,
    title: "A workspace per client",
    body: "Each company stays separate. Invite a team, then give people a role: owner, admin, manager, editor, approver, or analyst.",
  },
  {
    icon: Image,
    title: "Library and Studio",
    body: "Keep images with the workspace. Studio can draft copy for review. Nothing is published from Studio.",
  },
  {
    icon: Flag,
    title: "Campaigns you can plan",
    body: "Name the work, set a budget and a goal, and track what you type in. Results are not pulled from ad networks.",
  },
];

const plans = [PLANS.trial, PLANS.influencer, PLANS.studio, PLANS.agency];

const previews = [
  {
    day: 2,
    status: "In review",
    brand: "Primary brand · Instagram, Facebook",
    title: "Weekend special is ready for approval",
    body: "Caption fits both networks. Photo is attached. Waiting on an approver.",
  },
  {
    day: 4,
    status: "Queued",
    brand: "Lunch counter · X, Threads",
    title: "Thursday soup is on the calendar",
    body: "Tomato and basil, noon to two. The same line is scheduled for both networks.",
  },
  {
    day: 1,
    status: "Draft",
    brand: "Studio · TikTok",
    title: "Behind the pass, thirty seconds",
    body: "A short clip of the lunch rush. Still a draft. Nothing is sent from here.",
  },
  {
    day: 5,
    status: "Approved",
    brand: "Primary brand · Facebook, Google Business",
    title: "Saturday hours are confirmed",
    body: "Open until nine. An approver signed off. It sits on Saturday in this workspace.",
  },
  {
    day: 0,
    status: "In review",
    brand: "Catering · LinkedIn",
    title: "Office lunch menus go out Monday",
    body: "Three options, one photo. Waiting on the client before it can be queued.",
  },
  {
    day: 6,
    status: "Queued",
    brand: "Primary brand · Instagram",
    title: "Sunday roast, last seating at eight",
    body: "Caption is under the limit. The photo is in the library for this brand.",
  },
];

// Shuffled once per page load in the browser. The server (and hydration) use
// the fixed order, so the markup matches; React then switches to the shuffle.
let shuffled: typeof previews | null = null;
function shuffledPreviews() {
  if (!shuffled) {
    const list = [...previews];
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const current = list[i];
      list[i] = list[j];
      list[j] = current;
    }
    shuffled = list;
  }
  return shuffled;
}
const fixedPreviews = () => previews;
const noSubscription = () => () => {};

function DeskPreview() {
  const order = useSyncExternalStore(noSubscription, shuffledPreviews, fixedPreviews);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      setIndex((current) => (current + 1) % order.length);
    }, 4600);
    return () => window.clearInterval(timer);
  }, [order]);

  const post = order[index] ?? order[0];
  return (
    <div className="rounded-2xl border border-line bg-panel p-4 shadow-[0_20px_50px_-30px_rgba(0,0,0,0.45)]" aria-hidden>
      <div className="mb-4 flex items-center justify-between text-xs text-muted">
        <span>This week</span>
        <span className="rounded-full bg-chip px-2.5 py-1 text-warn">{post.status}</span>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-muted">
        {["M", "T", "W", "T", "F", "S", "S"].map((day, dayIndex) => (
          <div key={day + dayIndex} className="grid gap-1">
            <span>{day}</span>
            <span className={`grid h-10 place-items-center rounded-lg transition-colors duration-300 ${dayIndex === post.day ? "bg-ink text-paper" : "bg-chip text-ink"}`}>{9 + dayIndex}</span>
          </div>
        ))}
      </div>
      <article className="mt-4 rounded-xl border border-line bg-paper p-4">
        <p className="text-xs text-muted">{post.brand}</p>
        <h2 className="mt-1 font-display text-2xl leading-tight">{post.title}</h2>
        <p className="mt-2 text-sm text-muted">{post.body}</p>
      </article>
    </div>
  );
}

export function LandingPage() {
  const { year } = landingRoute.useLoaderData();
  const { user, isPending } = useCurrentUserState();
  const signedIn = Boolean(user) && !isPending;

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <header className="sticky top-0 z-20 border-b border-line bg-paper/95 backdrop-blur-sm">
        <div className="mx-auto flex w-full max-w-6xl items-center gap-2 px-4 py-3 md:px-8">
          <a href="#top" className="min-w-0 shrink">
            <Logo className="h-12 w-auto md:h-16" />
          </a>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <nav className="mr-3 hidden items-center gap-5 text-sm md:flex" aria-label="Page">
              <a href="#desk" className="inline-flex min-h-11 items-center">The desk</a>
              <a href="#plans" className="inline-flex min-h-11 items-center">Plans</a>
            </nav>
            <ThemeToggle />
            <Link to="/login" className="inline-flex min-h-11 items-center px-2 text-sm font-medium">
              Sign in
            </Link>
            <Link to="/signup" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-line px-3 text-sm font-medium">
              Create account
            </Link>
            {signedIn ? (
              <Link to="/app" className="inline-flex min-h-11 items-center justify-center rounded-lg bg-ink px-3 text-sm font-medium text-paper">
                Open workspace
              </Link>
            ) : null}
          </div>
        </div>
      </header>

      <main id="top">
        <section className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-12 md:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] md:items-center md:px-8 md:py-20">
          <div>
            <p className="text-xs font-semibold tracking-[0.16em] text-muted uppercase">Social operations desk</p>
            <h1 className="mt-3 font-display text-5xl leading-[0.95] md:text-7xl">Plan the posts. Keep each client in its own workspace.</h1>
            <p className="mt-5 max-w-xl text-lg text-pretty text-muted">
              Sociola is where a team drafts, reviews, and schedules social work for more than one company. The calendar, the queue, and the approvals stay in one desk.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/signup" className="inline-flex min-h-11 items-center justify-center rounded-lg bg-ink px-5 text-sm font-medium text-paper">
                Create account
              </Link>
              <Link to="/login" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-line bg-panel px-5 text-sm font-medium">
                Sign in
              </Link>
              {signedIn ? (
                <Link to="/app" className="inline-flex min-h-11 items-center justify-center rounded-lg px-5 text-sm font-medium">
                  Open workspace
                </Link>
              ) : null}
            </div>
            <p className="mt-6 text-sm text-muted">
              Networks in the composer: {PROVIDERS.map((item) => item.label).join(", ")}.
            </p>
          </div>

          <DeskPreview />
        </section>

        <section id="desk" className="border-t border-line">
          <div className="mx-auto w-full max-w-6xl px-4 py-14 md:px-8">
            <h2 className="font-display text-4xl md:text-5xl">What the desk does</h2>
            <p className="mt-3 max-w-2xl text-muted">The same tools you open after you sign in. Built for operators who run more than one brand.</p>
            <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {features.map((feature) => (
                <li key={feature.title} className="rounded-2xl border border-line bg-panel p-5">
                  <feature.icon className="size-5" aria-hidden />
                  <h3 className="mt-4 text-lg font-medium">{feature.title}</h3>
                  <p className="mt-2 text-sm text-pretty text-muted">{feature.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="border-t border-line">
          <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-14 md:grid-cols-3 md:px-8">
            {[
              ["1", "Open a company", "Create an account and name the client. That workspace does not share posts with the next one."],
              ["2", "Draft and review", "Write the post, attach an image, and send it to an approver when the workspace requires it."],
              ["3", "Put it on the calendar", "Schedule inside Sociola. The queue keeps what is due with that workspace."],
            ].map(([step, title, body]) => (
              <div key={step}>
                <p className="font-display text-4xl text-muted">{step}</p>
                <h2 className="mt-2 text-xl font-medium">{title}</h2>
                <p className="mt-2 text-sm text-pretty text-muted">{body}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="plans" className="border-t border-line">
          <div className="mx-auto w-full max-w-6xl px-4 py-14 md:px-8">
            <h2 className="font-display text-4xl md:text-5xl">Room to grow</h2>
            <p className="mt-3 max-w-2xl text-muted">Plans set limits inside a workspace. Changing a plan does not charge a card. No payment provider is connected.</p>
            <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {plans.map((plan) => (
                <li key={plan.id} className={`rounded-2xl border p-5 ${plan.id === "studio" ? "border-ink bg-panel" : "border-line bg-paper"}`}>
                  <p className="text-xs font-semibold tracking-[0.14em] text-muted uppercase">{plan.priceLabel}</p>
                  <h3 className="mt-2 font-display text-3xl">{plan.label}</h3>
                  <ul className="mt-4 grid gap-2 text-sm text-muted">
                    <li>{plan.brands} brands</li>
                    <li>{plan.accounts} accounts</li>
                    <li>{plan.postsPerMonth} queued posts a month</li>
                    <li>{plan.members === 1 ? "1 person" : `${plan.members} people`}</li>
                  </ul>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="border-t border-line">
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-14 md:flex-row md:items-end md:justify-between md:px-8">
            <div className="max-w-xl">
              <h2 className="font-display text-4xl">Start a workspace</h2>
              <p className="mt-3 text-sm text-pretty text-muted">
                Live posting starts only after that network's app keys are set and the account is connected. Until then, Sociola plans and records the work here.
              </p>
            </div>
            {signedIn ? (
              <Link to="/app" className="inline-flex min-h-11 items-center justify-center rounded-lg bg-ink px-5 text-sm font-medium text-paper">
                Open workspace
              </Link>
            ) : (
              <Link to="/signup" className="inline-flex min-h-11 items-center justify-center rounded-lg bg-ink px-5 text-sm font-medium text-paper">
                Create account
              </Link>
            )}
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm text-muted md:px-8">
          <Logo className="h-12 w-auto md:h-16" />
          <p>Sociola © {year}</p>
        </div>
      </footer>
    </div>
  );
}
