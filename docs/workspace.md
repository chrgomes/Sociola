# Sociola workspace guide

Sociola is a desk for planning social work for more than one company. Each company is its own workspace. A person can belong to more than one workspace and switch with the menu at the top.

This guide matches the app as it runs today. Where a network, email, or card charge is not connected, the page says so and the app does not pretend the action happened.

## Sign in and public pages

| Page | Address | What it does |
| --- | --- | --- |
| Landing | `/` | Explains the product. The logo, **Create account**, and **Sign in** start from here. |
| Sign in | `/login` | Email and password. On a local development server the demo owner is `admin@sociola.app` / `SociolaAdmin1`; a deployed app has no demo logins. An account whose email is not confirmed gets a code first. |
| Create account | `/signup` | Name, company, email, and password. A 6-digit code is required before the workspace opens. |
| Forgot password | `/forgot-password` | Sends a 6-digit code, then asks for a new password. |
| New password | `/reset-password` | Older reset links still land here. |
| Missing page | any unknown address | 404 card. **Go back** returns to the previous page. **Home** opens the landing page. After 4 seconds it goes back on its own. |

The logo on the sign-in and account pages returns to the landing page. The arrow in the top left goes to the previous page, or home if there is not one.

The account is created only once the 6-digit code proves the email, and the password is set after that. A deployed app emails the code through SMTP. A local development server shows it on the page instead. The code expires in 5 minutes.

## How a workspace is organized

- **Workspace.** One company. The name and time zone are in Settings.
- **Brand.** A voice inside the workspace. Posts and accounts can be tied to a brand.
- **Role.** What the signed-in person is allowed to do in that workspace.
- **Plan.** Trial, Influencer, Studio, or Agency. The plan sets limits. It does not charge a card.

Roles:

| Role | Can |
| --- | --- |
| Owner | Everything, including billing, pausing the workspace, and deleting it. |
| Admin | Everything except billing and pausing. |
| Manager | Write, approve, schedule, connect accounts, and automations. |
| Editor | Read and write drafts. |
| Approver | Read and decide approvals. |
| Analyst | Read only. |

## Workspace pages

### Dashboard

Address: `/app`

The home of the signed-in workspace. It shows your role, time zone, and counts of drafts, posts in review, queued posts, sandbox records, and failed posts. Those counts are records stored in Sociola. They are not numbers from Instagram, X, or any other network.

**Create post** opens the composer.

### Calendar

Address: `/app/calendar`

A month of scheduled posts. Suggested times are editorial defaults, not performance data. On a wide screen you can drag a post to another day. You can also set the time on the row.

### Create

Address: `/app/compose`

One master caption, then a version for each network. Character limits are checked on the page and again on the server.

- **Save draft** keeps it editable.
- **Submit** sends it to Approvals when the workspace requires approval.
- **Queue** stores a scheduled record. A connected text network can accept it when it is due. A sandbox handle is only recorded. Instagram, TikTok, YouTube, and Pinterest still need a public media file, which this app does not host.
- A sandbox record locks so the log stays intact. Duplicate it to start another draft.

### Studio

Address: `/app/studio`

Drafts copy with the assistant. The draft stays editable and is not published. Each run counts against the plan. Image generation needs an API key on the server. Without that key, Studio does not invent an image.

### Library

Address: `/app/library`

Stores JPEG, PNG, WebP, and GIF files with the workspace. Video files are refused because file hosting for video is not connected. Images stay private, so they are not a public URL a network can fetch.

### Inbox

Address: `/app/inbox`

A log your team types in. Nothing is fetched from a network. A reply saved here is not sent.

### Analytics

Address: `/app/analytics`

Charts count posts stored in Sociola. Reach, impressions, and follower growth stay empty until a connected network grants insights.

### Campaigns

Address: `/app/campaigns`

A name, dates, budget, and KPI you type in. Actuals are manual. They are not imported from an ad account.

### Listening

Address: `/app/listening`

A keyword reminder. Sociola does not scrape networks or store public posts.

### Automations

Address: `/app/automations`

Rules that notify owners, admins, and managers. They do not post, reply, or call a network. A notification does not trigger another rule.

### Approvals

Address: `/app/approvals`

Posts waiting for a decision. Approve, request changes, or reject. Rejection cancels the post. Changes sends it back to the editor. Editors can see status elsewhere. Approvers, managers, admins, and owners decide here.

### Accounts

Address: `/app/accounts`

Networks: Instagram, Facebook, LinkedIn, TikTok, YouTube, Pinterest, X, Threads, and Google Business.

**Connect** opens that network's permission screen. The button stays off until that network's client id and secret are set on the server. The card shows the API version, the review date, and the redirect path.

Instagram, TikTok, YouTube, and Pinterest cannot be queued for publishing. Their files stay private.

**Publishing recovery** lists failed and unconfirmed jobs. Send again only when a person chooses it. Close an unconfirmed job if you do not want another attempt. A job that already succeeded is not sent twice.

**Record a handle only** saves a name. It does not sign in and does not post.

A due post is sent only when that network is connected and accepts it. Text can go to X, Facebook, LinkedIn, Threads, and Google Business after a real connection. The other networks connect, but a post is not sent from here without a public image or video.

### Team

Address: `/app/team`

Invite a person by email and role. They get an invite email, and they join once they create an account or sign in with that same address, which they confirm with an emailed code. No account or password is made for them. The plan limits how many people a workspace can hold, and pending invites count toward it.

### Billing

Address: `/app/billing`

Switch Trial, Influencer, Studio, or Agency. This changes the limits in the workspace. No card is charged, because a payment service is not connected.

Trial: 2 brands, 4 accounts, 30 posts a month, 3 members.
Influencer: 3 brands, 8 accounts, 100 posts a month, 1 member. For one person running their own brands.
Studio: 8 brands, 20 accounts, 300 posts a month, 12 members.
Agency: 30 brands, 80 accounts, 2,000 posts a month, 50 members.

### Settings

Address: `/app/settings`

- Rename the workspace.
- Pick the time zone. Times are stored in UTC and shown in that zone.
- Require approval before a manager can queue a post.
- Create another workspace.
- Load or remove sample posts. Samples are labeled.
- The owner can pause or delete the workspace. Pause blocks changes until an owner resumes it.

## What is stored, and what is not sent

- Posts, brands, campaigns, team rows, and uploaded images are stored in the workspace database.
- With no `DATABASE_URL`, the database is in memory and resets when the app process stops.
- With `DATABASE_URL`, the same tables live in Postgres.
- Network tokens, when a real connection succeeds, stay on the server. They are not shown in the browser.
- Passwords are stored by the sign-in service, not as plain text on the page.

## Where the code lives

| Folder or file | What it is |
| --- | --- |
| `src/components/sociola/landing.tsx` | Landing page. |
| `src/components/sociola/login-screen.tsx` | Sign in, create account, and password reset. |
| `src/components/sociola/desk.tsx` | Most workspace screens. |
| `src/components/sociola/compose.tsx` | The post composer. |
| `src/components/sociola/shell.tsx` | The side menu and top bar. |
| `src/lib/sociola/api.ts` | Server actions for the desk. |
| `src/lib/sociola/networks.server.ts` | Network connect and send. |
| `src/lib/auth/` | Sign in, codes, and sessions. |
| `src/lib/error-component.tsx` | The 404 page. |
| `migrations/` | Database tables. |
| `public/` | Logo, icon, and manifest. |
