# Socialynx

Web app for planning, reviewing, and queueing social posts. Sign-in is email and password out of the box. Google, X, live network posting, Stripe, and AI are not wired until you add your own keys.

## Run in VS Code

1. Install Node.js 22.
2. Open this folder in VS Code.
3. In the terminal:

```bash
npm install
npm run dev
```

4. Open http://localhost:8080

The first email sign-up creates a workspace. Posts stay in an embedded database that resets when you stop the dev server.

## Optional

- `DATABASE_URL` — Postgres connection string. Without it, the app uses an in-memory database.
- `GEMINI_API_KEY` — Studio uses Google Gemini for drafts and images. Create the key in [Google AI Studio](https://aistudio.google.com/apikey).
- `XAI_API_KEY` — used for Studio only when `GEMINI_API_KEY` is not set.
- Google and X buttons call a sign-in broker that exists only in the hosted preview. Use email and password locally.
