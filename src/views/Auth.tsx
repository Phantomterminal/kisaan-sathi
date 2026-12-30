import { motion } from "framer-motion";
import { createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, updateProfile } from "firebase/auth";
import { ArrowRight, Bot, CloudSunRain, Eye, EyeOff, Landmark, ScanLine, TrendingUp } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { GoogleButton } from "../components/GoogleButton";
import { Field, Landscape, Logo, Segmented, Spinner } from "../components/ui";
import { actionCodeSettings, authErrorMessage, passwordProblem } from "../lib/auth";
import { accountOf, firebaseAuth, isFirebaseConfigured, signInWithGoogle, type AccountUser } from "../lib/firebase";

const highlights = [
  { icon: ScanLine, title: "Instant diagnosis", detail: "Photo-based disease & weed ID" },
  { icon: CloudSunRain, title: "Micro-climate", detail: "GPS-precise forecasts" },
  { icon: TrendingUp, title: "Mandi pulse", detail: "Prices & sell signals" },
  { icon: Landmark, title: "Scheme matcher", detail: "Find grants you qualify for" },
];

export { passwordProblem } from "../lib/auth";

// Slows down password guessing from this browser; Firebase also rate-limits sign-ins on its side.
const failedSignIns: number[] = [];
const LOCK_AFTER = 5;
const LOCK_MS = 60_000;

export function AuthScreen({ onGuest }: { onGuest: (name: string) => void }) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  // Hidden field real people never see or fill; bots that fill every input get ignored.
  const [trap, setTrap] = useState("");

  async function run(action: () => Promise<void>) {
    if (!firebaseAuth) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (failure) {
      setError(authErrorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const address = email.trim();
    // Bots that fill the hidden field get the same neutral notice as everyone else, so nothing looks "stuck" if a
    // browser's autofill ever fills it for a real person: they can clear their autofill and try again.
    if (trap) {
      setTrap("");
      setNotice("Something filled a hidden field on this form (often browser autofill). Please press the button again.");
      return;
    }
    void run(async () => {
      if (mode === "signin") {
        const recent = failedSignIns.filter((time) => Date.now() - time < LOCK_MS);
        if (recent.length >= LOCK_AFTER) throw new Error(`Too many tries. Wait ${Math.ceil((LOCK_MS - (Date.now() - recent[0])) / 1000)} seconds, or use “Forgot password”.`);
        try {
          const credential = await signInWithEmailAndPassword(firebaseAuth!, address, password);
          failedSignIns.length = 0;
          // Firebase lets an unconfirmed account in; the app then locks the farm behind
          // VerifyEmailScreen. Send a fresh link if the first one never arrived.
          if (!credential.user.emailVerified) void sendEmailVerification(credential.user, actionCodeSettings()).catch(() => undefined);
        } catch (failure) {
          failedSignIns.push(Date.now());
          throw failure;
        }
        return;
      }
      const weak = passwordProblem(password);
      if (weak) throw new Error(weak);
      const credential = await createUserWithEmailAndPassword(firebaseAuth!, address, password);
      const displayName = name.trim();
      if (displayName) await updateProfile(credential.user, { displayName }).catch(() => undefined);
      await sendEmailVerification(credential.user, actionCodeSettings()).catch(() => undefined);
      // The app switches to the verification screen as soon as Firebase reports this user.
    });
  };

  const resetPassword = () => {
    if (!email.trim()) {
      setError("Enter your email first, then choose “Forgot password”.");
      return;
    }
    void run(async () => {
      await sendPasswordResetEmail(firebaseAuth!, email.trim(), actionCodeSettings());
      setNotice("If an account exists for this email, a reset link is on its way. Open it to set a new password.");
    });
  };

  const google = () => {
    void run(async () => {
      await signInWithGoogle();
    });
  };

  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden overflow-hidden lg:block">
        <Landscape className="absolute inset-0 h-full w-full" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0e1512] via-[#0e1512]/40 to-transparent" />
        <div className="relative flex h-full flex-col justify-between p-12 text-[#f1f5f2]">
          <div className="flex items-center gap-3"><Logo size={44} /><span className="text-2xl font-extrabold tracking-tight">Kisaan Sathi</span></div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#ec7b5c]">Advanced AI for agriculture</p>
            <h1 className="mt-3 max-w-lg text-5xl font-bold leading-[1.02] tracking-tight">Computer vision and predictive ML for every field.</h1>
            <div className="mt-10 grid max-w-xl grid-cols-2 gap-3">
              {highlights.map(({ icon: Icon, title, detail }) => (
                <div key={title} className="rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur">
                  <Icon size={20} className="text-[#ec7b5c]" />
                  <p className="mt-3 font-semibold">{title}</p>
                  <p className="text-sm text-white/60">{detail}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="flex items-center justify-center px-5 py-10">
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-3 lg:hidden"><Logo size={40} /><span className="text-2xl font-extrabold tracking-tight">Kisaan Sathi</span></div>
          <p className="kicker">{mode === "signin" ? "Welcome back" : "Get started"}</p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight">{mode === "signin" ? "Sign in to your farm" : "Create your farm account"}</h2>
          <p className="mt-2 text-muted">One dashboard for diagnosis, forecasts, prices and schemes — in your language.</p>

          {isFirebaseConfigured ? (
            <>
              <div className="mt-6"><Segmented label="Account action" value={mode} onChange={(next) => { setMode(next); setError(""); setNotice(""); }} options={[{ value: "signin", label: "Sign in" }, { value: "signup", label: "Create account" }]} /></div>
              <form className="mt-5 space-y-4" onSubmit={submit}>
                <input type="text" name="ks_field_7" tabIndex={-1} autoComplete="off" data-lpignore="true" data-1p-ignore="true" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" value={trap} onChange={(event) => setTrap(event.target.value)} />
                {mode === "signup" && <Field label="Full name"><input className="input" required value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" /></Field>}
                <Field label="Email"><input className="input" required type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" /></Field>
                <Field label="Password">
                  <span className="relative block">
                    <input className="input pr-11" required minLength={mode === "signup" ? 8 : 6} type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={mode === "signin" ? "current-password" : "new-password"} />
                    <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-muted" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button>
                  </span>
                </Field>
                {error && <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
                {notice && <p role="status" className="rounded-xl bg-leaf-soft px-3 py-2 text-sm text-leaf">{notice}</p>}
                <button className="btn-primary w-full py-3" disabled={busy}>{busy ? <Spinner /> : null}{mode === "signin" ? "Sign in" : "Create account"}</button>
                {mode === "signin" && <button type="button" className="w-full text-center text-sm text-muted hover:text-ink" onClick={resetPassword} disabled={busy}>Forgot password?</button>}
              </form>
              <div className="my-5 flex items-center gap-3 text-xs text-faint"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
              <GoogleButton onClick={google} disabled={busy} />
            </>
          ) : (
            <p className="mt-6 rounded-xl bg-surface-2 px-4 py-3 text-sm text-muted">Accounts are not configured on this server (set VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_PROJECT_ID and VITE_FIREBASE_APP_ID). You can use Kisaan Sathi as a guest — your data stays on this device.</p>
          )}
          <div className="mt-6"><GuestEntry onGuest={onGuest} /></div>
          <a href="#/bazaar" className="mt-6 flex items-center gap-3 rounded-2xl border border-line bg-surface-2 p-4 transition hover:border-accent">
            <span className="text-3xl" aria-hidden>🧺</span>
            <span className="flex-1">
              <span className="block font-semibold">Not a farmer? Shop on Kisaan Bazaar</span>
              <span className="block text-xs text-muted">Buy fresh, verified produce directly from farmers near you.</span>
            </span>
            <ArrowRight size={16} className="text-accent" />
          </a>
          <p className="mt-6 flex items-center gap-2 text-xs text-faint"><Bot size={14} /> Kisaan Sathi Bot understands 10 Indian languages by voice.</p>
        </motion.div>
      </section>
    </main>
  );
}

/**
 * Firebase creates and signs in the account before the confirmation link is opened.
 * This screen stands between that account and the farm: it re-checks the account
 * every few seconds (and when the tab regains focus), so the app unlocks on its own
 * once the link has been opened in another tab or on the phone.
 */
export function VerifyEmailScreen({ account, onVerified, onSignOut }: { account: AccountUser; onVerified: (next: AccountUser) => void; onSignOut: () => void }) {
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const checking = useRef(false);

  async function check(quiet = true) {
    const user = firebaseAuth?.currentUser;
    if (!user || checking.current) return;
    checking.current = true;
    if (!quiet) setBusy(true);
    try {
      await user.reload();
      if (user.emailVerified) {
        onVerified(accountOf(user) ?? account);
        return;
      }
      if (!quiet) setError("Not confirmed yet. Open the link in your email, then try again — check the spam folder too.");
    } catch (failure) {
      if (!quiet) setError(authErrorMessage(failure));
    } finally {
      checking.current = false;
      if (!quiet) setBusy(false);
    }
  }

  useEffect(() => {
    const timer = window.setInterval(() => void check(), 5000);
    const onVisible = () => { if (document.visibilityState === "visible") void check(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account.uid]);

  async function resend() {
    const user = firebaseAuth?.currentUser;
    if (!user) {
      setError("Your session has ended. Sign in again to get a new confirmation link.");
      return;
    }
    setResending(true);
    setError("");
    setNotice("");
    try {
      await sendEmailVerification(user, actionCodeSettings());
      setNotice(`Confirmation email sent again to ${account.email}.`);
    } catch (failure) {
      setError(authErrorMessage(failure));
    } finally {
      setResending(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center px-5 py-10">
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="card w-full max-w-md space-y-4 p-6 sm:p-8">
        <div className="flex items-center gap-3"><Logo size={40} /><span className="text-2xl font-extrabold tracking-tight">Kisaan Sathi</span></div>
        <p className="kicker">One last step</p>
        <h1 className="text-3xl font-bold tracking-tight">Confirm your email</h1>
        <p className="text-sm text-muted">
          We sent a confirmation link to <span className="font-semibold text-ink">{account.email}</span>. Open it, then come back — this page checks on its own and unlocks your farm as soon as your email is confirmed.
        </p>
        {error && <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        {notice && <p role="status" className="rounded-xl bg-leaf-soft px-3 py-2 text-sm text-leaf">{notice}</p>}
        <button type="button" className="btn-primary w-full py-3" disabled={busy} onClick={() => void check(false)}>
          {busy ? <Spinner /> : null} I've confirmed my email
        </button>
        <button type="button" className="btn-ghost w-full py-3" disabled={resending} onClick={() => void resend()}>
          {resending ? <Spinner /> : null} Resend confirmation email
        </button>
        <p className="text-center text-xs text-faint">Can't find it? Check the spam folder, or make sure the address above has no typos.</p>
        <button type="button" className="w-full text-center text-sm text-muted hover:text-ink" onClick={onSignOut}>Use a different account</button>
      </motion.div>
    </main>
  );
}

function GuestEntry({ onGuest }: { onGuest: (name: string) => void }) {
  const [name, setName] = useState("");
  return (
    <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); onGuest(name.trim() || "Farmer"); }}>
      <input className="input" placeholder="Your name (optional)" value={name} onChange={(event) => setName(event.target.value)} aria-label="Your name for guest mode" />
      <button className="btn-ghost shrink-0">Continue as guest <ArrowRight size={15} /></button>
    </form>
  );
}
