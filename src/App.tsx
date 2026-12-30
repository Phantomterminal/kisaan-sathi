import { onAuthStateChanged } from "firebase/auth";
import { lazy, Suspense, useEffect, useState, type ComponentType } from "react";
import { BotProvider } from "./components/bot";
import { GrowthTransition } from "./components/growth";
import { Shell } from "./components/Shell";
import { Logo, Spinner } from "./components/ui";
import { accountOf, firebaseAuth, finishGoogleRedirect, type AccountUser } from "./lib/firebase";
import { readStore, writeStore } from "./lib/format";
import { FarmProvider, useFarm, type Route, type User } from "./lib/store";
import { AuthScreen, VerifyEmailScreen } from "./views/Auth";

const view = (loader: () => Promise<object>, name: string) =>
  lazy(() => loader().then((module) => ({ default: (module as Record<string, ComponentType>)[name] })));

const views: Record<Route, ComponentType> = {
  today: view(() => import("./views/Today"), "Today"),
  scan: view(() => import("./views/Scan"), "Scan"),
  yield: view(() => import("./views/Yield"), "YieldView"),
  irrigation: view(() => import("./views/Irrigation"), "Irrigation"),
  climate: view(() => import("./views/Climate"), "Climate"),
  market: view(() => import("./views/Market"), "Market"),
  schemes: view(() => import("./views/Schemes"), "Schemes"),
  insurance: view(() => import("./views/Insurance"), "Insurance"),
  sell: view(() => import("./views/Sell"), "Sell"),
  planner: view(() => import("./views/Planner"), "Planner"),
  assistant: view(() => import("./views/Assistant"), "Assistant"),
  farm: view(() => import("./views/Farm"), "Farm"),
  plans: view(() => import("./views/Plans"), "Plans"),
};
const Onboarding = view(() => import("./views/Onboarding"), "Onboarding");
const SellerApp = lazy(() => import("./seller/SellerApp").then((module) => ({ default: module.SellerApp })));
const BazaarApp = lazy(() => import("./market/Bazaar").then((module) => ({ default: module.BazaarApp })));
// The buyer marketplace lives at #/bazaar and needs no farmer account.
const isBazaar = () => /^#\/?bazaar(\/|$)/.test(window.location.hash);

const GUEST_KEY = "kisaansathi:guest";

function Splash() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 text-muted">
      <Logo size={52} />
      <span className="flex items-center gap-2 text-sm"><Spinner /> Preparing your fields…</span>
    </div>
  );
}

/** New farmers set up their own farm first; everyone else goes straight to the app. */
function Gate() {
  const { onboarded, settings, modeTransition, finishModeTransition, tx } = useFarm();
  if (!onboarded) {
    return (
      <Suspense fallback={<Splash />}>
        <Onboarding />
      </Suspense>
    );
  }
  return (
    <>
      {settings.mode === "seller" ? (
        <Suspense fallback={<Splash />}>
          <SellerApp />
        </Suspense>
      ) : (
        <BotProvider>
          <Shell>
            <CurrentView />
          </Shell>
        </BotProvider>
      )}
      <GrowthTransition show={modeTransition === "seller"} title={tx("Kisaan Bazaar · Seller Studio", "किसान बाज़ार · विक्रेता स्टूडियो")} subtitle={tx("From your field to the buyer's table", "आपके खेत से खरीदार की थाली तक")} onDone={finishModeTransition} />
    </>
  );
}

function CurrentView() {
  const { route } = useFarm();
  const View = views[route];
  return (
    <Suspense fallback={<div className="flex h-64 items-center justify-center text-muted"><Spinner /></div>}>
      <View />
    </Suspense>
  );
}

export default function App() {
  // undefined = Firebase is still restoring a saved session (or finishing a Google redirect).
  const [account, setAccount] = useState<AccountUser | null | undefined>(firebaseAuth ? undefined : null);
  const [guest, setGuest] = useState(() => readStore<{ name: string } | null>(GUEST_KEY, null));
  const [bazaar, setBazaar] = useState(isBazaar);

  useEffect(() => {
    const onHash = () => setBazaar(isBazaar());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (!firebaseAuth) return;
    // Picks up a Google sign-in that fell back to a full-page redirect.
    void finishGoogleRedirect();
    return onAuthStateChanged(firebaseAuth, (user) => setAccount(accountOf(user)));
  }, []);

  async function signOut() {
    if (account) await firebaseAuth?.signOut().catch(() => undefined);
    try {
      localStorage.removeItem(GUEST_KEY);
    } catch {
      // Storage disabled: in-memory state is reset below anyway.
    }
    setGuest(null);
    window.location.hash = "";
  }

  if (bazaar) {
    return (
      <Suspense fallback={<Splash />}>
        <BazaarApp />
      </Suspense>
    );
  }
  if (account === undefined) return <Splash />;

  // Firebase signs a new account in before its email is confirmed. Keep the farm
  // locked until the confirmation link is opened, so nobody gets in on a typo.
  if (account && !account.emailVerified) {
    return <VerifyEmailScreen account={account} onVerified={setAccount} onSignOut={() => void signOut()} />;
  }

  const user: User | null = account
    ? { id: account.uid, name: account.name || "Farmer", email: account.email, guest: false }
    : guest
      ? { id: "guest", name: guest.name, email: "", guest: true }
      : null;

  if (!user) {
    return <AuthScreen onGuest={(name) => { writeStore(GUEST_KEY, { name }); setGuest({ name }); }} />;
  }

  return (
    <FarmProvider key={user.id} user={user} onSignOut={signOut}>
      <Gate />
    </FarmProvider>
  );
}
