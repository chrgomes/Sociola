# Platform governance

Server checks live in `scripts/platform-access.mjs` and `src/lib/marquee/api.ts`. Hiding a button is not authorization.

## Roles

| Role | Can | Cannot |
|---|---|---|
| super | Every platform permission, including granting super admin | Change their own role |
| operations | Read users and workspaces, publishing control, switches, audit | Delete logins, billing, grant roles |
| security | Read, audit, assign roles except super admin | Grant super admin, billing, publishing control |
| billing | Read workspaces, record a credit or plan change, audit | Charge a card, delete logins |
| support | Open a timed read-only support session, audit | Publish, bill, delete, or enter a workspace without a session |
| integration | Read publishing, change the integrations switch, remove a social account | Delete logins, grant roles |

Organization roles (owner, admin, manager, editor, approver, analyst) still apply inside a workspace. A platform role does not skip them except where the table above says so.

## What is enforced

- Support sessions last 5 to 60 minutes, require a reason, and block every permission except read.
- Deleting a login requires the email typed back and a reason. The actor is written to `platform_audit`.
- Turning a switch off requires the word PAUSE. `publishing` stops new sends. `ai` blocks Studio calls. `automations` skips rules.
- Billing adjustments are notes. No card is charged.
- Platform actions are limited to 30 a minute per login.
- The console cannot delete audit rows.

## What is not connected

- MFA and passkeys.
- A payment provider. Revenue on the console is unavailable.
- A separate tamper-proof audit store. Rows sit in the app database.
- Dual approval from a second person. Granting super admin is limited to an existing super admin, audited, and cannot be self-assigned.
- Alerts to an outside incident system.
- The local preview still creates `super@socialynx.app` so the console can be opened. That seed does not run when `NODE_ENV` is production or `VERCEL` is set.
