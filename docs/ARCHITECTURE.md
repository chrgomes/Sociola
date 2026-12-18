# Sociola

Social operations desk: plan, review, queue, and keep an honest record.

The running app is one web product with server functions, Postgres, and sign-in (Google, X, or email). A split Angular/Nest/Redis/BullMQ stack is not what runs here. The queue is Postgres: due rows are claimed with `update ... where status = 'scheduled'`, attempts use a unique idempotency key, and the outcome is `not_sent` unless a real provider confirms otherwise. No provider is configured, so that confirmation never happens in this build.

## Tenancy

Every mutation loads the caller's membership for the workspace id and checks a role. Queries are filtered by that workspace. Roles: owner, admin, manager, editor, approver, analyst.

## Plans

Trial, Influencer, Studio, and Agency limits live in `src/lib/sociola/domain.ts`. Billing changes entitlements only. No card is charged.

## Networks

Capability notes live on each provider in `domain.ts` and on the Accounts screen. Sandbox accounts store a handle, not a token.

## Privacy

Deleting a workspace cascades its rows. This app does not claim PIPEDA compliance.
