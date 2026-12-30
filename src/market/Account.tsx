// The buyer's account corner of Kisaan Bazaar: the header button, and the sheet
// behind it that signs a consumer in, creates an account, or signs out. Shopping
// as a guest stays one tap away — nothing here blocks a basket.
import { LogOut, Mail, UserRound } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { GoogleButton } from "../components/GoogleButton";
import { cx, Field, Modal, Spinner } from "../components/ui";
import { askedToSignIn, rememberAskedToSignIn, useBazaarAuth } from "./auth";
import { useBazaar } from "./state";

type Mode = "signin" | "signup";

export function AccountButton() {
  const { t } = useBazaar();
  const { account, configured, ready } = useBazaarAuth();
  const [open, setOpen] = useState(false);
  // A buyer arriving without an account — first visit, or back after signing out — is offered one
  // straight away; waving it off (or signing out) must not bring it back while they are still shopping.
  const [asked, setAsked] = useState(askedToSignIn);
  // Waits for `ready`, so a buyer whose session is still being restored is never asked to sign in again.
  useEffect(() => {
    if (!configured || !ready || account || asked) return;
    setAsked(true);
    rememberAskedToSignIn(true);
    setOpen(true);
  }, [configured, ready, account, asked]);
  if (!configured) return null;
  const initial = (account?.name || account?.email || "").trim().slice(0, 1).toUpperCase();
  return (
    <>
      <button
        className={cx("icon-btn", account && "!border-accent")}
        onClick={() => setOpen(true)}
        aria-label={account ? t("Your account: {email}", { email: account.email }) : t("Sign in")}
      >
        {account && initial
          ? <span className="text-[13px] font-extrabold text-accent">{initial}</span>
          : <UserRound size={17} className={cx(!ready && "opacity-50")} />}
      </button>
      <AccountSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** Shown on the orders screen, where signing in is the difference between seeing an order and not. */
export function SignInPrompt() {
  const { t } = useBazaar();
  const { account, configured } = useBazaarAuth();
  const [open, setOpen] = useState(false);
  if (!configured || account) return null;
  return (
    <>
      <div className="mt-4 flex items-center gap-3 rounded-2xl border border-line bg-surface-2 p-4">
        <Mail size={18} className="shrink-0 text-accent" />
        <p className="min-w-0 flex-1 text-sm">
          <b>{t("Sign in to keep your orders")}</b> {t("so your basket, orders and delivery codes open on any phone you use.")}
        </p>
        <button className="btn-primary shrink-0" onClick={() => setOpen(true)}>{t("Sign in")}</button>
      </div>
      <AccountSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function AccountSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useBazaar();
  const auth = useBazaarAuth();
  const [mode, setMode] = useState<Mode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const run = async (action: () => Promise<string | null | void>) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const message = await action();
      if (typeof message === "string") setNotice(t(message));
    } catch (problem) {
      setError(t(problem instanceof Error ? problem.message : "That didn't go through."));
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (mode === "signin") {
        const result = await auth.signIn(email, password);
        if (result === "verified") onClose();
        return null;
      }
      await auth.signUp(name, email, password);
      // The account stays pending until the confirmation link is opened; the sheet
      // then shows the "Confirm your email" panel instead of the form.
      return null;
    });
  };

  if (auth.account) {
    return (
      <Modal open={open} onClose={onClose} title={t("Your account")}>
        <div className="flex items-center gap-3">
          <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-base font-extrabold text-accent">
            {(auth.account.name || auth.account.email).slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0">
            <span className="block truncate font-semibold">{auth.account.name}</span>
            <span className="block truncate text-xs text-muted">{auth.account.email}</span>
          </span>
        </div>
        <p className="mt-4 text-sm text-muted">{t("Your orders, offers and delivery address follow this account on every phone you sign in on.")}</p>
        {error && <p role="alert" className="mt-4 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        <button
          className="btn-ghost mt-5 w-full py-3"
          disabled={busy}
          onClick={() => void run(async () => {
            await auth.signOut();
            onClose();
          })}
        >
          {busy ? <Spinner /> : <LogOut size={15} />} {t("Sign out")}
        </button>
      </Modal>
    );
  }

  if (auth.pendingEmail) {
    return (
      <Modal open={open} onClose={onClose} title={t("Confirm your email")}>
        <p className="text-sm text-muted">
          {t("We sent a confirmation link to")} <span className="font-semibold text-ink">{auth.pendingEmail}</span>. {t("Open it, then confirm here so your orders follow this account.")}
        </p>
        {error && <p role="alert" className="mt-4 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        {notice && <p role="status" className="mt-4 rounded-xl bg-leaf-soft px-3 py-2 text-sm text-leaf">{notice}</p>}
        <button
          className="btn-primary mt-4 w-full py-3"
          disabled={busy}
          onClick={() => void run(async () => {
            const verified = await auth.refreshVerification();
            if (verified) {
              onClose();
              return null;
            }
            return "Not confirmed yet. Open the link in your email, then try again.";
          })}
        >
          {busy ? <Spinner /> : null} {t("I've confirmed my email")}
        </button>
        <button
          className="btn-ghost mt-3 w-full py-3"
          disabled={busy}
          onClick={() => void run(() => auth.resendVerification())}
        >
          {t("Resend confirmation email")}
        </button>
        <button
          type="button"
          className="mt-4 w-full text-center text-sm text-muted hover:text-ink"
          disabled={busy}
          onClick={() => void run(async () => {
            await auth.signOut();
            return null;
          })}
        >
          {t("Use a different account")}
        </button>
      </Modal>
    );
  }

  return (
    <Modal open={open} onClose={onClose} title={mode === "signin" ? t("Sign in") : t("Create your account")}>
      <p className="text-sm text-muted">{t("Keep your orders, offers and delivery address on every phone you use. You can also keep shopping as a guest.")}</p>
      <div className="mt-4 flex gap-2" role="tablist" aria-label={t("Account action")}>
        {([["signin", t("Sign in")], ["signup", t("Create account")]] as const).map(([value, label]) => (
          <button
            key={value}
            role="tab"
            aria-selected={mode === value}
            className={cx("chip flex-1 justify-center py-2 text-sm font-semibold", mode === value && "!border-accent !text-accent")}
            onClick={() => {
              setMode(value);
              setError("");
              setNotice("");
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <form className="mt-4 space-y-3" onSubmit={submit}>
        {mode === "signup" && (
          <Field label={t("Your name")}>
            <input className="input" required value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" />
          </Field>
        )}
        <Field label={t("Email")}>
          <input className="input" required type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" />
        </Field>
        <Field label={t("Password")} hint={mode === "signup" ? t("At least 8 characters, with letters and numbers.") : undefined}>
          <input
            className="input"
            required
            minLength={mode === "signup" ? 8 : 6}
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
          />
        </Field>
        {error && <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        {notice && <p role="status" className="rounded-xl bg-leaf-soft px-3 py-2 text-sm text-leaf">{notice}</p>}
        <button className="btn-primary w-full py-3" disabled={busy}>
          {busy ? <Spinner /> : null} {mode === "signin" ? t("Sign in") : t("Create account")}
        </button>
        {mode === "signin" && (
          <button
            type="button"
            className="w-full text-center text-sm text-muted hover:text-ink"
            disabled={busy}
            onClick={() => {
              if (!email.trim()) {
                setError(t("Enter your email first."));
                return;
              }
              void run(() => auth.resetPassword(email));
            }}
          >
            {t("Forgot password?")}
          </button>
        )}
      </form>
      <div className="my-4 flex items-center gap-3 text-xs text-faint"><span className="h-px flex-1 bg-line" />{t("or")}<span className="h-px flex-1 bg-line" /></div>
      <GoogleButton label={t("Continue with Google")} disabled={busy} onClick={() => void run(async () => { await auth.signInWithGoogle(); return null; })} />
      <button type="button" className="mt-4 w-full text-center text-sm font-semibold text-accent" onClick={onClose}>{t("Keep shopping as a guest")}</button>
    </Modal>
  );
}
