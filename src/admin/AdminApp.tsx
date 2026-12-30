// Admin console for Kisaan Sathi + Kisaan Bazaar (served at /admin.html, its own bundle).
// Signs in with a Firebase account (email/password or Google); every call goes to /api/admin/*,
// where the server checks the confirmed account against ADMIN_EMAILS. Nothing here holds a secret:
// the browser only sends its Firebase ID token.
import { onAuthStateChanged, sendEmailVerification, signInWithEmailAndPassword } from "firebase/auth";
import { LogOut, RefreshCw, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { GoogleButton } from "../components/GoogleButton";
import { Badge, cx, Field, Logo, Segmented, Spinner } from "../components/ui";
import { actionCodeSettings, authErrorMessage } from "../lib/auth";
import { accountOf, firebaseAuth, finishGoogleRedirect, isFirebaseConfigured, signInWithGoogle, type AccountUser } from "../lib/firebase";
import { rupees } from "../lib/format";

type Tab = "overview" | "users" | "premium" | "gateway" | "orders" | "sellers" | "log";
const TABS: { value: Tab; label: string }[] = [
  { value: "overview", label: "Overview" }, { value: "users", label: "Users" }, { value: "premium", label: "Premium" },
  { value: "gateway", label: "Payments" }, { value: "orders", label: "Orders & payouts" }, { value: "sellers", label: "Sellers" }, { value: "log", label: "Audit log" },
];

async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = await firebaseAuth?.currentUser?.getIdToken();
  const response = await fetch(`/api/admin${path}`, {
    method: init.method ?? "GET",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw Object.assign(new Error(data.error ?? `Error ${response.status}`), { status: response.status });
  return data;
}

const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—");

export function AdminApp() {
  const [account, setAccount] = useState<AccountUser | null | undefined>(firebaseAuth ? undefined : null);
  const [admin, setAdmin] = useState<{ email: string } | null>(null);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    if (!firebaseAuth) return;
    void finishGoogleRedirect();
    return onAuthStateChanged(firebaseAuth, (user) => setAccount(accountOf(user)));
  }, []);

  useEffect(() => {
    setAdmin(null);
    setProblem("");
    if (!account || !account.emailVerified) return;
    api<{ email: string }>("/me").then(setAdmin, (error: Error) => setProblem(error.message));
  }, [account]);

  if (!isFirebaseConfigured || !firebaseAuth) return <Centered><p>Accounts (Firebase) aren't configured for this build, so the admin console can't sign in.</p></Centered>;
  if (account === undefined) return <Centered><Spinner /></Centered>;
  if (!account) return <Login />;
  if (!account.emailVerified) return <Unverified email={account.email} />;
  if (problem) {
    return (
      <Centered>
        <p className="font-semibold">{problem}</p>
        <p className="mt-1 text-sm text-muted">Signed in as {account.email}.</p>
        <button className="btn-ghost mt-4" onClick={() => void firebaseAuth!.signOut()}><LogOut size={15} /> Sign out</button>
      </Centered>
    );
  }
  if (!admin) return <Centered><Spinner /> <span className="ml-2 text-sm text-muted">Checking admin access…</span></Centered>;
  return <Console email={admin.email} />;
}

function Unverified({ email }: { email: string }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function resend() {
    const user = firebaseAuth?.currentUser;
    if (!user) return;
    setBusy(true);
    setMessage("");
    try {
      await sendEmailVerification(user, actionCodeSettings());
      setMessage(`Confirmation email sent again to ${email}.`);
    } catch (failure) {
      setMessage(authErrorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Centered>
      <p className="font-semibold">Confirm your email first</p>
      <p className="mt-1 text-sm text-muted">We sent a confirmation link to {email}. Open it, then reload this page.</p>
      {message && <p role="status" className="mt-3 text-sm">{message}</p>}
      <button className="btn-ghost mt-4 w-full" disabled={busy} onClick={() => void resend()}>{busy ? <Spinner /> : null} Resend confirmation email</button>
      <button className="btn-ghost mt-2 w-full" onClick={() => void firebaseAuth?.signOut()}><LogOut size={15} /> Sign out</button>
    </Centered>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return <main className="grid min-h-screen place-items-center bg-bg p-6 text-ink"><div className="card card-pad max-w-md text-center">{children}</div></main>;
}

function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function signIn(action: () => Promise<unknown>) {
    if (!firebaseAuth) return;
    setBusy(true);
    setError("");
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
    void signIn(() => signInWithEmailAndPassword(firebaseAuth!, email.trim(), password));
  };
  const google = () => void signIn(() => signInWithGoogle());
  return (
    <main className="grid min-h-screen place-items-center bg-bg p-6 text-ink">
      <form className="card card-pad w-full max-w-sm space-y-4" onSubmit={submit} aria-label="Admin sign in">
        <div className="flex items-center gap-3"><Logo size={36} /><div><p className="font-bold">Kisaan Sathi admin</p><p className="text-xs text-muted">Kisaan Sathi · Kisaan Bazaar</p></div></div>
        <Field label="Admin email"><input className="input" type="email" required autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} /></Field>
        <Field label="Password"><input className="input" type="password" required autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></Field>
        {error && <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? <Spinner /> : <ShieldCheck size={16} />} Sign in</button>
        <div className="flex items-center gap-3 text-xs text-faint"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
        <GoogleButton onClick={google} disabled={busy} />
        <p className="text-xs text-muted">Only accounts on the server's admin list get in. Every action is recorded in the audit log.</p>
      </form>
    </main>
  );
}

function Console({ email }: { email: string }) {
  const [tab, setTab] = useState<Tab>("overview");
  return (
    <main className="min-h-screen bg-bg text-ink">
      <header className="sticky top-0 z-10 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3">
          <Logo size={30} />
          <p className="font-bold">Admin console</p>
          <Badge tone="sky">Kisaan Sathi + Bazaar</Badge>
          <span className="ml-auto text-xs text-muted">{email}</span>
          <button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => void firebaseAuth!.signOut()}><LogOut size={14} /> Sign out</button>
        </div>
        <div className="mx-auto max-w-7xl overflow-x-auto px-4 pb-3"><Segmented label="Section" value={tab} options={TABS} onChange={setTab} size="sm" /></div>
      </header>
      <div className="mx-auto max-w-7xl p-4">
        {tab === "overview" && <Overview go={setTab} />}
        {tab === "users" && <Users />}
        {tab === "premium" && <Premium />}
        {tab === "gateway" && <Gateway />}
        {tab === "orders" && <Orders />}
        {tab === "sellers" && <Sellers />}
        {tab === "log" && <AuditLog />}
      </div>
    </main>
  );
}

/** Loads one admin endpoint, with reload and error display. */
function useAdmin<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const reload = useCallback(() => {
    setLoading(true);
    setError("");
    api<T>(path).then(setData, (failure: Error) => setError(failure.message)).finally(() => setLoading(false));
  }, [path]);
  useEffect(reload, [reload]);
  return { data, error, loading, reload };
}

function Section({ title, loading, error, reload, children, note }: { title: string; loading: boolean; error: string; reload: () => void; children: ReactNode; note?: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-bold">{title}</h1>
        {loading && <Spinner />}
        <button className="btn-ghost ml-auto px-3 py-1.5 text-xs" onClick={reload}><RefreshCw size={13} /> Refresh</button>
      </div>
      {note && <p className="text-xs text-muted">{note}</p>}
      {error && <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
      {children}
    </section>
  );
}

function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: "leaf" | "amber" | "danger" }) {
  return (
    <div className="card card-pad">
      <p className="stat-label">{label}</p>
      <p className={cx("mt-1 text-2xl font-bold", tone === "leaf" && "text-leaf", tone === "amber" && "text-amber", tone === "danger" && "text-danger")}>{value}</p>
    </div>
  );
}

function Table({ head, children, empty }: { head: string[]; children: ReactNode[]; empty: string }) {
  if (!children.length) return <p className="card card-pad text-sm text-muted">{empty}</p>;
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[720px] text-left text-sm">
        <thead className="border-b border-line text-xs uppercase text-muted"><tr>{head.map((cell) => <th key={cell} className="px-3 py-2 font-semibold">{cell}</th>)}</tr></thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  );
}

/** A button that asks once more (and optionally for a reason) before it does anything. */
function Act({ label, run, danger, needsReason, onDone }: { label: string; run: (reason: string) => Promise<unknown>; danger?: boolean; needsReason?: boolean; onDone: (message: string) => void }) {
  const [armed, setArmed] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  if (!armed) return <button className={cx("btn-ghost px-2.5 py-1 text-xs", danger && "text-danger")} onClick={() => setArmed(true)}>{label}</button>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {needsReason && <input className="input h-7 w-40 px-2 py-1 text-xs" placeholder="Reason" value={reason} onChange={(event) => setReason(event.target.value)} aria-label={`${label} reason`} />}
      <button
        className={cx("btn-primary px-2.5 py-1 text-xs", danger && "bg-danger")}
        disabled={busy || (needsReason && !reason.trim())}
        onClick={async () => {
          setBusy(true);
          try {
            await run(reason.trim());
            onDone(`${label}: done.`);
            setArmed(false);
          } catch (error) {
            onDone(`${label} failed: ${(error as Error).message}`);
          } finally {
            setBusy(false);
          }
        }}
      >{busy ? <Spinner /> : `Confirm ${label.toLowerCase()}`}</button>
      <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setArmed(false)}>Cancel</button>
    </span>
  );
}

function Notice({ message }: { message: string }) {
  return message ? <p role="status" className="rounded-xl bg-surface-2 px-3 py-2 text-sm">{message}</p> : null;
}

// ---------- Sections ----------

type OverviewData = {
  users: { total: number; withProblems: number; unconfirmed: number } | null;
  premium: { activePaid: number; activeTrials: number; revenue: number };
  escrow: { orders: number; held: number; released: number; refunded: number; onHold: number; openDisputes: number; awaitingInspection: number };
  gateway: { mode: string; collected: number; net: number; refunded: number } | null;
};

function Overview({ go }: { go: (tab: Tab) => void }) {
  const { data, error, loading, reload } = useAdmin<OverviewData>("/overview");
  return (
    <Section title="Overview" loading={loading} error={error} reload={reload}>
      {data && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <button className="text-left" onClick={() => go("users")}><Stat label="Users" value={data.users?.total ?? "—"} /></button>
          <button className="text-left" onClick={() => go("users")}><Stat label="Users with sign-in problems" value={data.users?.withProblems ?? "—"} tone={data.users?.withProblems ? "amber" : undefined} /></button>
          <button className="text-left" onClick={() => go("premium")}><Stat label="Active Pro (paid / trial)" value={`${data.premium.activePaid} / ${data.premium.activeTrials}`} tone="leaf" /></button>
          <button className="text-left" onClick={() => go("premium")}><Stat label="Pro revenue" value={rupees(data.premium.revenue)} /></button>
          <button className="text-left" onClick={() => go("gateway")}><Stat label={`Gateway collected (${data.gateway?.mode ?? "?"} mode)`} value={data.gateway ? rupees(data.gateway.collected) : "—"} /></button>
          <button className="text-left" onClick={() => go("gateway")}><Stat label="Gateway net (after refunds and fees)" value={data.gateway ? rupees(data.gateway.net) : "—"} tone="leaf" /></button>
          <button className="text-left" onClick={() => go("orders")}><Stat label="Farmer payouts held now" value={rupees(data.escrow.held)} tone="amber" /></button>
          <button className="text-left" onClick={() => go("orders")}><Stat label="Paid out to farmers" value={rupees(data.escrow.released)} tone="leaf" /></button>
          <button className="text-left" onClick={() => go("orders")}><Stat label="Open complaints" value={data.escrow.openDisputes} tone={data.escrow.openDisputes ? "danger" : undefined} /></button>
          <button className="text-left" onClick={() => go("orders")}><Stat label="Payouts frozen by admin" value={data.escrow.onHold} tone={data.escrow.onHold ? "amber" : undefined} /></button>
          <button className="text-left" onClick={() => go("orders")}><Stat label="Waiting for wholesale inspection" value={data.escrow.awaitingInspection} /></button>
          <button className="text-left" onClick={() => go("orders")}><Stat label="Refunded to buyers" value={rupees(data.escrow.refunded)} /></button>
        </div>
      )}
    </Section>
  );
}

type AdminUser = { id: string; email: string; name: string; provider: string; createdAt: string | null; lastSignInAt: string | null; confirmed: boolean; banned: boolean; problems: string[] };

function Users() {
  const { data, error, loading, reload } = useAdmin<{ users: AdminUser[] }>("/users");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [onlyProblems, setOnlyProblems] = useState(false);
  const done = (message: string) => { setNotice(message); reload(); };
  const users = (data?.users ?? []).filter((user) => (!onlyProblems || user.problems.length) && (!query || `${user.email} ${user.name}`.toLowerCase().includes(query.toLowerCase())));
  return (
    <Section title="Users" loading={loading} error={error} reload={reload} note="Accounts for both apps (Firebase). Most sign-in failures are an unconfirmed email or a forgotten password: confirm the email, or make a reset link and send it to the user.">
      <div className="flex flex-wrap items-center gap-2">
        <input className="input max-w-xs" placeholder="Search email or name" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search users" />
        <label className="chip cursor-pointer"><input type="checkbox" checked={onlyProblems} onChange={(event) => setOnlyProblems(event.target.checked)} /> Only users with problems</label>
      </div>
      <Notice message={notice} />
      <Table head={["User", "Joined", "Last sign-in", "Status", "Actions"]} empty="No users match.">
        {users.map((user) => (
          <tr key={user.id} className="align-top">
            <td className="px-3 py-2"><p className="font-semibold">{user.email || "(no email)"}</p><p className="text-xs text-muted">{user.name} · {user.provider}</p></td>
            <td className="px-3 py-2 text-xs">{when(user.createdAt)}</td>
            <td className="px-3 py-2 text-xs">{when(user.lastSignInAt)}</td>
            <td className="px-3 py-2">{user.problems.length ? user.problems.map((problem) => <p key={problem} className="text-xs text-amber">{problem}</p>) : <Badge tone="leaf">OK</Badge>}</td>
            <td className="space-y-1 px-3 py-2">
              {!user.confirmed && <Act label="Confirm email" run={() => api(`/users/${user.id}/confirm`, { method: "POST" })} onDone={done} />}
              {user.email && <Act label="Reset link" run={async () => { const { link } = await api<{ link: string }>(`/users/${user.id}/reset-link`, { method: "POST", body: { email: user.email } }); await navigator.clipboard?.writeText(link).catch(() => undefined); setNotice(`Password reset link for ${user.email} (copied to clipboard — send it to the user; it works once): ${link}`); }} onDone={(message) => message.includes("failed") && setNotice(message)} />}
              {user.banned
                ? <Act label="Unblock" run={() => api(`/users/${user.id}/unblock`, { method: "POST" })} onDone={done} />
                : <Act label="Block" danger run={() => api(`/users/${user.id}/block`, { method: "POST" })} onDone={done} />}
            </td>
          </tr>
        ))}
      </Table>
    </Section>
  );
}

type Subscriber = { kind: "paid" | "trial"; user: string; plan: string; amount: number; at: string | null; until: number | null; active: boolean; ref: string };

function Premium() {
  const { data, error, loading, reload } = useAdmin<{ activePaid: number; activeTrials: number; revenue: number; subscribers: Subscriber[] }>("/premium");
  return (
    <Section title="Premium (Kisaan Sathi Pro)" loading={loading} error={error} reload={reload} note="Every Pro purchase verified by the server, and every free trial started since this console was added.">
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label="Active paid Pro" value={data.activePaid} tone="leaf" />
            <Stat label="Active trials" value={data.activeTrials} />
            <Stat label="Pro revenue (all time)" value={rupees(data.revenue)} />
          </div>
          <Table head={["User", "Plan", "Paid", "Started", "Valid until", "Status"]} empty="No Pro purchases or trials yet.">
            {data.subscribers.map((entry, index) => (
              <tr key={`${entry.ref}${entry.at}${index}`}>
                <td className="px-3 py-2 font-semibold">{entry.user}</td>
                <td className="px-3 py-2">{entry.plan}</td>
                <td className="px-3 py-2">{entry.amount ? rupees(entry.amount) : "—"}</td>
                <td className="px-3 py-2 text-xs">{when(entry.at)}</td>
                <td className="px-3 py-2 text-xs">{entry.until ? when(new Date(entry.until).toISOString()) : "—"}</td>
                <td className="px-3 py-2">{entry.active ? <Badge tone="leaf">Active</Badge> : <Badge tone="danger">Expired</Badge>}</td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </Section>
  );
}

type GatewayData = {
  mode: string; collected: number; refunded: number; fees: number; tax: number; net: number; capturedCount: number; failedCount: number; settled: number;
  byKind: Record<string, number>;
  recent: { id: string; amount: number; refunded: number; status: string; method: string; email: string; contact: string; kind: string; at: string; error: string }[];
};

function Gateway() {
  const { data, error, loading, reload } = useAdmin<GatewayData>("/gateway");
  return (
    <Section title="Payment gateway (Razorpay)" loading={loading} error={error} reload={reload} note="Straight from Razorpay's API. In test mode these are test payments; no real money moves.">
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label={`Collected (${data.mode} mode)`} value={rupees(data.collected)} />
            <Stat label="Refunded" value={rupees(data.refunded)} />
            <Stat label="Razorpay fees + tax" value={rupees(data.fees)} />
            <Stat label="Net in the gateway" value={rupees(data.net)} tone="leaf" />
            <Stat label="Settled to bank" value={rupees(data.settled)} />
            <Stat label="Successful payments" value={data.capturedCount} />
            <Stat label="Failed payments" value={data.failedCount} tone={data.failedCount ? "amber" : undefined} />
            <Stat label="Pro / Bazaar / other" value={`${rupees(data.byKind.Pro ?? 0)} · ${rupees(data.byKind.Bazaar ?? 0)} · ${rupees(data.byKind.Other ?? 0)}`} />
          </div>
          <Table head={["Payment", "For", "Amount", "Status", "Method", "Customer", "When"]} empty="No payments yet.">
            {data.recent.map((payment) => (
              <tr key={payment.id}>
                <td className="px-3 py-2 font-mono text-xs">{payment.id}</td>
                <td className="px-3 py-2">{payment.kind}</td>
                <td className="px-3 py-2">{rupees(payment.amount)}{payment.refunded ? <span className="text-xs text-muted"> (refunded {rupees(payment.refunded)})</span> : null}</td>
                <td className="px-3 py-2">{payment.status === "captured" ? <Badge tone="leaf">Paid</Badge> : payment.status === "failed" ? <Badge tone="danger">Failed</Badge> : <Badge tone="amber">{payment.status}</Badge>}{payment.error && <p className="text-xs text-danger">{payment.error}</p>}</td>
                <td className="px-3 py-2 text-xs">{payment.method}</td>
                <td className="px-3 py-2 text-xs">{payment.email}<br />{payment.contact}</td>
                <td className="px-3 py-2 text-xs">{when(payment.at)}</td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </Section>
  );
}

type OrderRow = {
  id: string; createdAt: string; status: string; mode: string; buyerType: string; buyer: { name: string; phone: string; place: string }; farmers: string[]; items: string[];
  total: number; farmerPayout: number; payment: { method: string; status: string };
  escrow: { status: string; amount: number; releaseDueAt: string | null; blockedBy?: string; settledBy?: string };
  dispute: { status: string; reason: string; note?: string } | null; adminHold: { reason: string; by: string } | null; inspection: { required: boolean; status: string }; photos: { seller: boolean; buyer: boolean };
};

function Orders() {
  const { data, error, loading, reload } = useAdmin<{ summary: OverviewData["escrow"]; orders: OrderRow[] }>("/orders");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState<"attention" | "held" | "all">("attention");
  const done = (message: string) => { setNotice(message); reload(); };
  const act = (id: string, action: string) => (reason: string) => api(`/orders/${id}/${action}`, { method: "POST", body: { reason } });
  const rows = (data?.orders ?? []).filter((order) =>
    filter === "all" ? true : filter === "held" ? order.escrow.status === "held" : order.escrow.status === "held" && (order.dispute?.status === "open" || order.adminHold || order.escrow.blockedBy));
  return (
    <Section title="Orders & farmer payouts" loading={loading} error={error} reload={reload} note="Buyer money is held until 24 h after the produce arrives (wholesale: after inspection). Freeze a payout you're unsure about, release it once delivery is confirmed, or refund the buyer.">
      {data && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Held now" value={rupees(data.summary.held)} tone="amber" />
          <Stat label="Paid out to farmers" value={rupees(data.summary.released)} tone="leaf" />
          <Stat label="Refunded to buyers" value={rupees(data.summary.refunded)} />
          <Stat label="Open complaints" value={data.summary.openDisputes} tone={data.summary.openDisputes ? "danger" : undefined} />
        </div>
      )}
      <Segmented label="Show" value={filter} onChange={setFilter} size="sm" options={[{ value: "attention", label: "Needs attention" }, { value: "held", label: "Money held" }, { value: "all", label: "All orders" }]} />
      <Notice message={notice} />
      <Table head={["Order", "Buyer → farmer", "Amount", "Delivery", "Payout", "Actions"]} empty="Nothing here.">
        {rows.map((order) => (
          <tr key={order.id} className="align-top">
            <td className="px-3 py-2"><p className="font-mono text-xs font-semibold">{order.id}</p><p className="text-xs text-muted">{when(order.createdAt)}</p><p className="text-xs">{order.items.join(", ")}</p></td>
            <td className="px-3 py-2 text-xs"><p className="font-semibold">{order.buyer.name} · {order.buyer.phone}</p><p className="text-muted">{order.buyer.place}</p><p>→ {order.farmers.join(", ")}</p></td>
            <td className="px-3 py-2 text-xs"><p className="font-semibold">{rupees(order.total)}</p><p className="text-muted">farmer gets {rupees(order.farmerPayout)}</p><p className="text-muted">{order.payment.method} · {order.payment.status}</p></td>
            <td className="px-3 py-2 text-xs"><p>{order.status} · {order.mode}</p><p className="text-muted">photos: farmer {order.photos.seller ? "✓" : "—"} · buyer {order.photos.buyer ? "✓" : "—"}</p>{order.inspection.required && <p className="text-muted">inspection: {order.inspection.status}</p>}</td>
            <td className="px-3 py-2 text-xs">
              {order.escrow.status === "held" ? <Badge tone="amber">Held</Badge> : order.escrow.status === "released" ? <Badge tone="leaf">Paid out</Badge> : <Badge tone="danger">Refunded</Badge>}
              {order.escrow.releaseDueAt && order.escrow.status === "held" && <p className="text-muted">due {when(order.escrow.releaseDueAt)}</p>}
              {order.escrow.blockedBy && <p className="text-amber">blocked by {order.escrow.blockedBy}</p>}
              {order.adminHold && <p className="text-amber">Frozen: {order.adminHold.reason} ({order.adminHold.by})</p>}
              {order.dispute && <p className={order.dispute.status === "open" ? "text-danger" : "text-muted"}>Complaint ({order.dispute.status}): {order.dispute.reason}{order.dispute.note ? ` — ${order.dispute.note}` : ""}</p>}
              {order.escrow.settledBy && <p className="text-muted">settled by {order.escrow.settledBy}</p>}
            </td>
            <td className="space-y-1 px-3 py-2">
              {order.escrow.status === "held" && !order.adminHold && <Act label="Freeze payout" needsReason run={act(order.id, "hold")} onDone={done} />}
              {order.adminHold && <Act label="Lift freeze" run={act(order.id, "unhold")} onDone={done} />}
              {order.escrow.status === "held" && order.status === "delivered" && <Act label="Release to farmer" run={act(order.id, "release")} onDone={done} />}
              {order.escrow.status === "held" && <Act label="Refund buyer" danger needsReason run={act(order.id, "refund")} onDone={done} />}
              {order.dispute?.status === "open" && <Act label="Reject complaint" needsReason run={act(order.id, "reject-complaint")} onDone={done} />}
            </td>
          </tr>
        ))}
      </Table>
    </Section>
  );
}

type SellerRow = {
  farmerId: string; name: string; phone: string; place: string; createdAt: string;
  kyc: { aadhaar: string; bank: string; landRecord: string; maskedAadhaar: string; ifsc: string };
  listings: { id: string; name: string; price: number; unit: string; available: number; active: boolean }[];
};

function Sellers() {
  const { data, error, loading, reload } = useAdmin<{ sellers: SellerRow[] }>("/sellers");
  const [notice, setNotice] = useState("");
  const done = (message: string) => { setNotice(message); reload(); };
  const kyc = (id: string, patch: Record<string, string>) => () => api(`/sellers/${encodeURIComponent(id)}/kyc`, { method: "POST", body: patch });
  return (
    <Section title="Sellers (Kisaan Bazaar)" loading={loading} error={error} reload={reload} note="Only sellers with Aadhaar and bank verified appear to buyers. Revoking either takes their produce off the bazaar at once.">
      <Notice message={notice} />
      <Table head={["Farmer", "KYC", "Listings", "Actions"]} empty="No sellers yet.">
        {(data?.sellers ?? []).map((seller) => {
          const verified = seller.kyc.aadhaar === "verified" && seller.kyc.bank === "verified";
          return (
            <tr key={seller.farmerId} className="align-top">
              <td className="px-3 py-2 text-xs"><p className="text-sm font-semibold">{seller.name}</p><p>{seller.phone} · {seller.place}</p><p className="text-muted">since {when(seller.createdAt)}</p></td>
              <td className="px-3 py-2 text-xs"><p>Aadhaar: {seller.kyc.aadhaar} {seller.kyc.maskedAadhaar}</p><p>Bank: {seller.kyc.bank} {seller.kyc.ifsc}</p><p>Land record: {seller.kyc.landRecord}</p></td>
              <td className="px-3 py-2 text-xs">
                {seller.listings.map((listing) => (
                  <p key={listing.id} className="flex flex-wrap items-center gap-1">
                    <span className={listing.active ? "" : "text-muted line-through"}>{listing.name} · {rupees(listing.price)}/{listing.unit} · {listing.available} left</span>
                    <Act label={listing.active ? "Hide" : "Show"} danger={listing.active} run={() => api(`/listings/${encodeURIComponent(listing.id)}/${listing.active ? "hide" : "show"}`, { method: "POST" })} onDone={done} />
                  </p>
                ))}
              </td>
              <td className="space-y-1 px-3 py-2">
                {verified
                  ? <Act label="Revoke KYC" danger run={kyc(seller.farmerId, { aadhaar: "none", bank: "none" })} onDone={done} />
                  : <Act label="Mark KYC verified" run={kyc(seller.farmerId, { aadhaar: "verified", bank: "verified" })} onDone={done} />}
                {seller.kyc.landRecord !== "verified" && <Act label="Verify land record" run={kyc(seller.farmerId, { landRecord: "verified" })} onDone={done} />}
              </td>
            </tr>
          );
        })}
      </Table>
    </Section>
  );
}

function AuditLog() {
  const { data, error, loading, reload } = useAdmin<{ log: { at: string; admin: string; action: string; target: string; detail: string }[] }>("/log");
  return (
    <Section title="Audit log" loading={loading} error={error} reload={reload} note="Every change made from this console, newest first.">
      <Table head={["When", "Admin", "Action", "Target", "Detail"]} empty="No admin actions yet.">
        {(data?.log ?? []).map((entry) => (
          <tr key={`${entry.at}${entry.target}`}>
            <td className="px-3 py-2 text-xs">{when(entry.at)}</td>
            <td className="px-3 py-2 text-xs">{entry.admin}</td>
            <td className="px-3 py-2 font-mono text-xs">{entry.action}</td>
            <td className="px-3 py-2 font-mono text-xs">{entry.target}</td>
            <td className="px-3 py-2 text-xs">{entry.detail}</td>
          </tr>
        ))}
      </Table>
    </Section>
  );
}
