# Production readiness

This note answers the commercial-readiness checklist. Sociola is **not** production-ready. A screen that renders, or a check that compiles, is not evidence that a feature is safe to sell.

## What the app now enforces

### Publishing

- Each due post creates one job per network and scheduled time.
- A job moves through queued, locked, sent, not sent, failed, dead, ambiguous, or closed.
- The same job is not sent again after `sent` or `not_sent`.
- A lock older than two minutes becomes unconfirmed. It is not sent again by itself.
- A failed job can be tried three times. After that it needs a person.
- Accounts shows those jobs. A manager can send again, or close an unconfirmed job without calling the network.
- Instagram, TikTok, YouTube, and Pinterest cannot be queued for publishing. Their files stay private, so those networks cannot fetch them.
- A connected account is accepted. A disconnected account is not.
- Each sweep writes one structured log line: `publish.sweep`.

### Networks

- Each network card shows the API version, the date the code was reviewed, the redirect path, and whether text can be sent.
- Connect stays off until that network's client id and secret are set.
- Live use still needs the network's own app review. The steps are on the Accounts page.

### AI

- Copy and images count against the plan.
- Each accepted request is stored with an estimated cost. Copy is 4 cents. An image is 12 cents. These are estimates, not an invoice.
- The workspace stops at 2,000 estimated cents in a month.
- Prompts are scrubbed for strings that look like keys before they leave the server.
- Automated publishing is not an AI action. A person still queues a post.

### People and data

- The dashboard lists the first setup steps from data that already exists.
- An owner can download posts, brands, and people. Tokens and passwords are left out.
- Deleting a workspace removes its rows.
- Disconnecting an account removes the stored token. It does not call the network's revoke endpoint.

## What is not done

These items are still open. Do not describe them as complete.

| Area | Gap |
| --- | --- |
| Workers | There is no separate process, distributed lock service, or dead-letter transport. Jobs live in Postgres and run when someone opens the workspace. |
| Monitoring | There is a log line. There is no metrics service, tracing, or pager. |
| Security review | No threat-model workshop, dependency scan, or secret scan is wired into a release pipeline. |
| Tenant tests | Queries are scoped by workspace id. There is no automated suite that tries to read another tenant's rows. |
| Backups | Without `DATABASE_URL`, data is in memory and dies with the process. With Postgres, backup and restore have not been tested here. |
| Email and payments | Sign-in codes, reset links and invites are sent by SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`). Without SMTP a deployed app cannot create accounts. Codes are shown on the page only in local development. Plans do not charge a card. |
| Public API | There is no supported external API, developer key, or signed webhook. Internal server functions are not a public interface. |
| Product analytics | Activation is the checklist on the dashboard. There is no retention, churn, or revenue dashboard. |
| Accessibility | The workspace has a skip link, labels, and a time zone. It has not been audited to WCAG 2.2 AA, and the copy is English only. |
| Incident response | There is no on-call rotation, rollback drill, or written restore test. |

## Release gate

Before any production release, do all of the following and keep the results:

1. Run unit tests, a migration on a copy of the database, and a restore of that copy.
2. Sign in as two companies and confirm neither can open the other's posts.
3. Queue a text post to a connected test account, then force a timeout and confirm the job stays unconfirmed.
4. Confirm no token appears in the export file, the page source, or the logs.
5. Write down what is still broken.

Until that record exists, this build is a working desk, not a commercial launch.

## Rate limits

Sign-in, code and reset requests are rate limited per client IP. On Vercel the IP is read from `x-vercel-forwarded-for` and `x-real-ip`, which Vercel sets itself. Behind another proxy, set `AUTH_IP_HEADERS` to the header that proxy sets (comma-separated, checked in order). Never list a header that clients can send directly. Without a usable IP header, all visitors share one limit.

## Paid plans

Each paid plan needs a Stripe price id and, for PayPal, a PayPal plan id:

| Plan | Stripe | PayPal |
|---|---|---|
| Influencer | `STRIPE_PRICE_INFLUENCER` | `PAYPAL_PLAN_INFLUENCER` |
| Studio | `STRIPE_PRICE_STUDIO` | `PAYPAL_PLAN_STUDIO` |
| Agency | `STRIPE_PRICE_AGENCY` | `PAYPAL_PLAN_AGENCY` |

Stripe and PayPal turn on once the Studio and Agency ids are set. Influencer is optional: without its id, checkout for Influencer says which setting is missing.
