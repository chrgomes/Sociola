import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { authClient, rememberBearerToken } from "@/lib/auth/client";
import { localOtp } from "@/lib/auth/local-reset-link";
import { createOrg, passwordStatus, replaceAssignedPassword } from "@/lib/marquee/api";
import { BackButton, Button, Field, Logo, controlClass } from "@/components/marquee/ui";
import { withPreviewPrefix } from "@/lib/preview-path-prefix";
import { passwordProblem } from "@/lib/auth/password-policy";
import { ThemeToggle } from "@/components/marquee/theme";

export const DEMO_EMAIL = "admin@marquee.app";
export const DEMO_PASSWORD = "MarqueeAdmin1";

function AuthShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="relative grid min-h-dvh place-items-center bg-paper px-5 py-10">
      <BackButton className="absolute top-3 left-3" />
      <ThemeToggle className="absolute top-3 right-3" />
      <div className="w-full max-w-sm">
        <div className="mb-8">
          <Link to="/" aria-label="Socialynx home" className="inline-flex rounded-lg">
            <Logo className="h-12 w-auto md:h-16" />
          </Link>
          <h1 className="mt-5 font-display text-4xl leading-none">{title}</h1>
        </div>
        {children}
      </div>
    </main>
  );
}

function Pending() {
  return (
    <main className="relative grid min-h-dvh place-items-center bg-paper">
      <ThemeToggle className="absolute top-3 right-3" />
      <div className="h-9 w-36 animate-pulse rounded-lg bg-chip" />
    </main>
  );
}

function keepSession(token: string | null | undefined) {
  if (token) rememberBearerToken(token);
}

async function openSession(email: string, password: string) {
  const first = await authClient.signIn.email({ email, password, callbackURL: "/app" });
  if (!first.error) {
    keepSession(first.data?.token);
    return;
  }
  const demo = email.trim().toLowerCase() === DEMO_EMAIL && password === DEMO_PASSWORD;
  if (!demo) throw new Error(first.error.message || "Could not sign in.");
  const created = await authClient.signUp.email({
    email: DEMO_EMAIL,
    password: DEMO_PASSWORD,
    name: "Admin",
    callbackURL: "/app",
  });
  if (!created.error) {
    keepSession(created.data?.token);
    return;
  }
  const again = await authClient.signIn.email({
    email: DEMO_EMAIL,
    password: DEMO_PASSWORD,
    callbackURL: "/app",
  });
  if (again.error) throw new Error(again.error.message || created.error.message || "Could not sign in.");
  keepSession(again.data?.token);
}

type OtpPurpose = "email-verification" | "forget-password";

async function sendCode(email: string, purpose: OtpPurpose) {
  const sent = await authClient.emailOtp.sendVerificationOtp({ email, type: purpose });
  if (sent.error) throw new Error(sent.error.message || "Could not create a code.");
  const saved = await localOtp({ data: { email, purpose } });
  return saved;
}

export function FirstPasswordScreen() {
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (password !== confirm) {
      setError("Those passwords do not match.");
      return;
    }
    const weak = passwordProblem(password);
    if (weak) {
      setError(weak);
      return;
    }
    setBusy(true);
    try {
      const result = await replaceAssignedPassword({ data: { current, next: password } });
      if (!result.ok) throw new Error(result.error);
      window.location.assign(withPreviewPrefix("/app"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the password.");
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Choose a new password">
      <form className="grid gap-4" onSubmit={(event) => void onSubmit(event)}>
        <p className="text-sm text-pretty text-muted">This is your first sign-in. The temporary password from the access email cannot stay. Choose a new one.</p>
        <Field label="Temporary password">
          <input className={controlClass} type="password" value={current} onChange={(event) => setCurrent(event.target.value)} autoComplete="current-password" required />
        </Field>
        <Field label="New password">
          <input className={controlClass} type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" minLength={8} required />
        </Field>
        <Field label="Confirm new password">
          <input className={controlClass} type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)} autoComplete="new-password" minLength={8} required />
        </Field>
        <p className="text-xs text-pretty text-muted">At least 8 characters, one uppercase letter, one number, and one symbol.</p>
        {error ? <p className="text-sm text-bad">{error}</p> : null}
        <Button type="submit" disabled={busy}>{busy ? "Saving" : "Save password"}</Button>
      </form>
    </AuthShell>
  );
}

export function LoginScreen() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await openSession(email.trim(), password);
      const status = await passwordStatus();
      window.location.assign(withPreviewPrefix(status.mustChange ? "/first-password" : "/app"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in.");
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Sign in">
      <form className="grid gap-4" onSubmit={(event) => void onSubmit(event)}>
        <Field label="Email">
          <input
            className={controlClass}
            type="email"
            name="email"
            autoComplete="off"
            autoCapitalize="none"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
        </Field>
        <Field label="Password">
          <input
            className={controlClass}
            type="password"
            name="password"
            autoComplete="off"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            minLength={8}
            required
          />
        </Field>
        {error ? <p className="text-sm text-bad">{error}</p> : null}
        <Button type="submit" disabled={busy}>
          {busy ? "Signing in" : "Sign in"}
        </Button>
      </form>
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1">
        <Link to="/forgot-password" className="inline-flex min-h-11 items-center text-sm font-medium">
          Forgot password
        </Link>
        <Link to="/signup" className="inline-flex min-h-11 items-center text-sm font-medium">
          Create account
        </Link>
      </div>
      <p className="mt-2 text-sm text-pretty text-muted">
        Testing admin is {DEMO_EMAIL} / {DEMO_PASSWORD}. Super admin is super@socialynx.app / SocialynxAdmin1.
      </p>
    </AuthShell>
  );
}

export function CreateAccountScreen() {
  const hold = useRef(false);
  const [step, setStep] = useState<"details" | "code">("details");
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [shown, setShown] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    hold.current = true;
    const weak = passwordProblem(password);
    if (weak) {
      setError(weak);
      setBusy(false);
      hold.current = false;
      return;
    }
    try {
      const created = await authClient.signUp.email({
        email: email.trim(),
        password,
        name: name.trim(),
        callbackURL: "/app",
      });
      if (created.error) throw new Error(created.error.message || "Could not create the account.");
      keepSession(created.data?.token);
      setStep("code");
      const saved = await sendCode(email.trim(), "email-verification");
      setShown(saved.code ?? "");
      setNote(
        saved.code
          ? "Email is not connected, so the 6-digit code is shown here. It expires in 5 minutes."
          : "Enter the 6-digit code sent to your email.",
      );
    } catch (err) {
      hold.current = false;
      setError(err instanceof Error ? err.message : "Could not create the account.");
    } finally {
      setBusy(false);
    }
  }

  async function onVerify(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const checked = await authClient.emailOtp.verifyEmail({ email: email.trim(), otp: code.trim() });
      if (checked.error) throw new Error(checked.error.message || "That code was not accepted.");
      keepSession(checked.data && "token" in checked.data ? String(checked.data.token ?? "") || null : null);
      const companyName = company.trim();
      if (companyName) {
        const workspace = await createOrg({ data: { name: companyName } });
        if (!workspace.ok) throw new Error(workspace.error || "Account created, but the company was not.");
      }
      hold.current = false;
      window.location.assign(withPreviewPrefix("/app"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "That code was not accepted.");
      setBusy(false);
    }
  }

  return (
    <AuthShell title={step === "code" ? "Enter code" : "Create account"}>
      {step === "details" ? (
        <form className="grid gap-4" onSubmit={(event) => void onSubmit(event)}>
          <Field label="Your name">
            <input className={controlClass} name="name" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required />
          </Field>
          <Field label="Company">
            <input className={controlClass} name="organization" autoComplete="organization" value={company} onChange={(event) => setCompany(event.target.value)} required />
          </Field>
          <Field label="Email">
            <input className={controlClass} type="email" name="email" autoComplete="email" autoCapitalize="none" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </Field>
          <Field label="Password">
            <input className={controlClass} type="password" name="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} required />
          </Field>
          <p className="text-xs text-pretty text-muted">At least 8 characters, one uppercase letter, one number, and one symbol.</p>
          {error ? <p className="text-sm text-bad">{error}</p> : null}
          <Button type="submit" disabled={busy}>{busy ? "Sending code" : "Send code"}</Button>
        </form>
      ) : (
        <form className="grid gap-4" onSubmit={(event) => void onVerify(event)}>
          <p className="text-sm text-pretty text-muted">Enter the code for {email.trim()} to finish creating the account.</p>
          {note ? <p className="text-sm text-pretty text-muted">{note}</p> : null}
          {shown ? <p className="rounded-lg border border-line bg-panel px-3 py-2 font-mono text-lg tracking-[0.3em]">{shown}</p> : null}
          <Field label="6-digit code">
            <input className={controlClass} name="otp" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value)} minLength={6} maxLength={6} required />
          </Field>
          {error ? <p className="text-sm text-bad">{error}</p> : null}
          <Button type="submit" disabled={busy}>{busy ? "Checking" : "Create account"}</Button>
        </form>
      )}
      <Link to="/login" className="mt-4 inline-flex min-h-11 items-center text-sm font-medium">
        Already have an account? Sign in
      </Link>
    </AuthShell>
  );
}

export function ForgotPasswordScreen() {
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [shown, setShown] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNote("");
    setShown("");
    try {
      const saved = await sendCode(email.trim(), "forget-password");
      if (!saved.code && saved.local) {
        setNote("No code was created for that email. Check the spelling, or create an account.");
      } else {
        setStep("code");
        setShown(saved.code ?? "");
        setNote(
          saved.code
            ? "Email is not connected, so the 6-digit code is shown here. It expires in 5 minutes."
            : "Enter the 6-digit code from your email, then choose a new password.",
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start a password reset.");
    } finally {
      setBusy(false);
    }
  }

  async function onReset(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (password !== confirm) {
      setError("Those passwords do not match.");
      return;
    }
    const weak = passwordProblem(password);
    if (weak) {
      setError(weak);
      return;
    }
    setBusy(true);
    try {
      const result = await authClient.emailOtp.resetPassword({ email: email.trim(), otp: code.trim(), password });
      if (result.error) throw new Error(result.error.message || "Could not update the password.");
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title={done ? "Password saved" : step === "code" ? "Enter code" : "Forgot password"}>
      {done ? (
        <p className="text-sm text-pretty text-muted">Password updated. Sign in with the new password.</p>
      ) : step === "email" ? (
        <form className="grid gap-4" onSubmit={(event) => void onSubmit(event)}>
          <Field label="Email">
            <input className={controlClass} type="email" name="email" autoComplete="email" autoCapitalize="none" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </Field>
          {error ? <p className="text-sm text-bad">{error}</p> : null}
          {note ? <p className="text-sm text-pretty text-muted">{note}</p> : null}
          <Button type="submit" disabled={busy}>{busy ? "Sending code" : "Send code"}</Button>
        </form>
      ) : (
        <form className="grid gap-4" onSubmit={(event) => void onReset(event)}>
          <p className="text-sm text-pretty text-muted">Enter the code for {email.trim()}, then choose a new password.</p>
          {note ? <p className="text-sm text-pretty text-muted">{note}</p> : null}
          {shown ? <p className="rounded-lg border border-line bg-panel px-3 py-2 font-mono text-lg tracking-[0.3em]">{shown}</p> : null}
          <Field label="6-digit code">
            <input className={controlClass} name="otp" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value)} minLength={6} maxLength={6} required />
          </Field>
          <Field label="New password">
            <input className={controlClass} type="password" name="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} required />
          </Field>
          <p className="text-xs text-pretty text-muted">At least 8 characters, one uppercase letter, one number, and one symbol.</p>
          <Field label="Confirm password">
            <input className={controlClass} type="password" name="confirm" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} minLength={8} required />
          </Field>
          {error ? <p className="text-sm text-bad">{error}</p> : null}
          <Button type="submit" disabled={busy}>{busy ? "Saving" : "Save password"}</Button>
        </form>
      )}
      <Link to="/login" className="mt-4 inline-flex min-h-11 items-center text-sm font-medium">
        Back to sign in
      </Link>
    </AuthShell>
  );
}

export function ResetPasswordScreen() {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const token = params.get("token") ?? "";
  const invalid = params.get("error") === "INVALID_TOKEN" || !token;
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (password !== confirm) {
      setError("Those passwords do not match.");
      return;
    }
    const weak = passwordProblem(password);
    if (weak) {
      setError(weak);
      return;
    }
    setBusy(true);
    try {
      const result = await authClient.resetPassword({ newPassword: password, token });
      if (result.error) throw new Error(result.error.message || "Could not update the password.");
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the password.");
      setBusy(false);
    }
  }

  return (
    <AuthShell title="New password">
      {invalid ? (
        <p className="text-sm text-pretty text-muted">This reset link is missing or no longer works.</p>
      ) : done ? (
        <p className="text-sm text-pretty text-muted">Password updated. Sign in with the new password.</p>
      ) : (
        <form className="grid gap-4" onSubmit={(event) => void onSubmit(event)}>
          <Field label="New password">
            <input
              className={controlClass}
              type="password"
              name="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={8}
              required
            />
          </Field>
          <p className="text-xs text-pretty text-muted">At least 8 characters, one uppercase letter, one number, and one symbol.</p>
          <Field label="Confirm password">
            <input
              className={controlClass}
              type="password"
              name="confirm"
              autoComplete="new-password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              minLength={8}
              required
            />
          </Field>
          {error ? <p className="text-sm text-bad">{error}</p> : null}
          <Button type="submit" disabled={busy}>
            {busy ? "Saving" : "Save password"}
          </Button>
        </form>
      )}
      <Link to={invalid ? "/forgot-password" : "/login"} className="mt-4 inline-flex min-h-11 items-center text-sm font-medium">
        {invalid ? "Request a new link" : "Sign in"}
      </Link>
    </AuthShell>
  );
}

