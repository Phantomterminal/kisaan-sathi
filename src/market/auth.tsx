// Consumer accounts for Kisaan Bazaar. Buying never requires one — a guest can
// still order — but signing in does two things a device key alone cannot:
//   • the buyer key that owns their orders and offers is stored on the account,
//     so the same basket history and delivery OTPs open on a new phone;
//   • name, mobile and address come back prefilled at checkout.
// Accounts are the same Firebase accounts the farmer app uses. The account's
// Bazaar corner (buyer key + saved checkout details) lives in Firestore behind
// /api/account/profile, which checks the Firebase ID token; without Firebase
// configured the bazaar simply stays guest-only (`configured` is false and no
// sign-in UI is shown).
import { createUserWithEmailAndPassword, onAuthStateChanged, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, signOut as firebaseSignOut, updateProfile, type User, type UserCredential } from "firebase/auth";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { API_BASE } from "../lib/api";
import { actionCodeSettings, authErrorMessage, passwordProblem } from "../lib/auth";
import { accountOf, firebaseAuth, finishGoogleRedirect, isFirebaseConfigured, signInWithGoogle } from "../lib/firebase";
import { buyerKey, forgetBuyerKey, setBuyerKey } from "./api";
import { useBazaar } from "./state";
import type { Buyer } from "./types";

export type BazaarAccount = { id: string; email: string; name: string };

/** The account's Bazaar corner, stored in Firestore via /api/account/profile. */
type SavedBuyer = Pick<Buyer, "name" | "phone" | "address" | "pincode"> & { place?: string };
type AccountProfile = {
  fullName?: string;
  bazaarBuyerKey?: string;
  bazaarBuyer?: SavedBuyer;
};

type BazaarAuthValue = {
  /** False when this deployment has no Firebase keys: the bazaar runs guest-only. */
  configured: boolean;
  /** False until the first account check finishes, so the header doesn't flash "Sign in". */
  ready: boolean;
  account: BazaarAccount | null;
  /** Email of a signed-in account that still has to confirm its address ("" otherwise). */
  pendingEmail: string;
  /** Resolves to "verified" once signed in, or "pending" when the email still needs confirming. */
  signIn: (email: string, password: string) => Promise<"verified" | "pending">;
  /** Creates the account and sends the confirmation link; the account stays pending until confirmed. */
  signUp: (name: string, email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<string>;
  /** Re-reads the signed-in account; true once its email is confirmed. */
  refreshVerification: () => Promise<boolean>;
  /** Sends a fresh confirmation link to the signed-in, not-yet-confirmed account. */
  resendVerification: () => Promise<string>;
  /** Keeps the checkout details on the account for the buyer's other devices. */
  rememberBuyer: (buyer: Buyer) => void;
};

/**
 * Whether this visit has already offered the buyer an account. Kept in session
 * storage, so the offer is made once per visit rather than on every screen, and
 * again the next time the bazaar is opened — including after a sign-out.
 */
const ASKED_KEY = "kisaansathi:bazaar:asked-sign-in";

export const askedToSignIn = () => {
  try {
    return sessionStorage.getItem(ASKED_KEY) === "1";
  } catch {
    // No session storage (private mode): offer it once per mount rather than never.
    return false;
  }
};

export const rememberAskedToSignIn = (asked: boolean) => {
  try {
    if (asked) sessionStorage.setItem(ASKED_KEY, "1");
    else sessionStorage.removeItem(ASKED_KEY);
  } catch {
    // Nothing to remember it in; the in-memory guard still stops a loop.
  }
};

const BazaarAuthContext = createContext<BazaarAuthValue | null>(null);

export function useBazaarAuth() {
  const value = useContext(BazaarAuthContext);
  if (!value) throw new Error("useBazaarAuth must be used inside <BazaarAuthProvider>");
  return value;
}

const bazaarAccountOf = (user: User): BazaarAccount => {
  const view = accountOf(user);
  return { id: user.uid, email: view?.email ?? "", name: view?.name ?? "" };
};

async function requestProfile(token: string, init: RequestInit = {}): Promise<AccountProfile> {
  const response = await fetch(`${API_BASE}/api/account/profile`, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await response.json().catch(() => ({}))) as { profile?: AccountProfile; error?: string };
  if (!response.ok) throw new Error(data.error ?? `Account error ${response.status}`);
  return data.profile ?? {};
}

async function readProfile(user: User): Promise<AccountProfile> {
  return requestProfile(await user.getIdToken());
}

async function saveProfile(user: User, patch: AccountProfile): Promise<void> {
  await requestProfile(await user.getIdToken(), { method: "PUT", body: JSON.stringify(patch) });
}

export function BazaarAuthProvider({ children }: { children: ReactNode }) {
  const { buyer, setBuyer } = useBazaar();
  const [account, setAccount] = useState<BazaarAccount | null>(null);
  const [pendingEmail, setPendingEmail] = useState("");
  const [ready, setReady] = useState(!isFirebaseConfigured);
  // The latest buyer profile, read inside callbacks without making them depend on it.
  const buyerRef = useRef(buyer);
  buyerRef.current = buyer;
  const linked = useRef<string | null>(null);

  /**
   * Ties the verified account and this device together: the account's buyer key
   * wins when it has one (the history follows the person), otherwise this device's
   * key is saved to the account (so a first sign-in keeps the orders already placed).
   */
  const link = useCallback(async (user: User) => {
    if (!user.emailVerified || linked.current === user.uid) return;
    linked.current = user.uid;
    try {
      const profile = await readProfile(user);
      const saved = profile.bazaarBuyerKey ?? "";
      const next: AccountProfile = {};
      // An account with a key hands it to this device; one without takes this device's key, so a
      // first sign-in keeps the orders already placed here.
      if (!setBuyerKey(saved)) next.bazaarBuyerKey = buyerKey();
      const displayName = (user.displayName ?? "").trim();
      if (displayName && !profile.fullName) next.fullName = displayName;
      if (Object.keys(next).length) await saveProfile(user, next);
      const details = profile.bazaarBuyer;
      // Only fill gaps: whatever the buyer typed on this device most recently stays.
      if (details) {
        const current = buyerRef.current;
        const merged: Buyer = {
          ...current,
          name: current.name || details.name || "",
          phone: current.phone || details.phone || "",
          address: current.address || details.address || "",
          pincode: current.pincode || details.pincode || "",
          place: current.place || details.place || "",
        };
        if (merged.name !== current.name || merged.phone !== current.phone || merged.address !== current.address || merged.pincode !== current.pincode || merged.place !== current.place) {
          setBuyer(merged);
        }
      }
    } catch {
      // The account still works; only the cross-device handover is skipped.
      linked.current = null;
    }
  }, [setBuyer]);

  useEffect(() => {
    if (!firebaseAuth) return;
    void finishGoogleRedirect();
    const stop = onAuthStateChanged(firebaseAuth, (user) => {
      const verified = Boolean(user?.emailVerified);
      setAccount(user && verified ? bazaarAccountOf(user) : null);
      setPendingEmail(user && !verified ? user.email ?? "" : "");
      setReady(true);
      if (user && verified) void link(user);
      else linked.current = null;
    });
    return stop;
  }, [link]);

  const value = useMemo<BazaarAuthValue>(() => ({
    configured: isFirebaseConfigured,
    ready,
    account,
    pendingEmail,
    async signIn(email, password) {
      if (!firebaseAuth) throw new Error("Accounts are not set up for this bazaar.");
      try {
        const credential = await signInWithEmailAndPassword(firebaseAuth, email.trim(), password);
        if (!credential.user.emailVerified) {
          // The email was never confirmed (or the link got lost): send a fresh one, then
          // wait on the "Confirm your email" panel instead of letting the account in.
          await sendEmailVerification(credential.user, actionCodeSettings()).catch(() => undefined);
          return "pending";
        }
        return "verified";
      } catch (failure) {
        throw new Error(authErrorMessage(failure));
      }
    },
    async signUp(name, email, password) {
      if (!firebaseAuth) throw new Error("Accounts are not set up for this bazaar.");
      const weak = passwordProblem(password);
      if (weak) throw new Error(weak);
      let credential: UserCredential;
      try {
        credential = await createUserWithEmailAndPassword(firebaseAuth, email.trim(), password);
      } catch (failure) {
        throw new Error(authErrorMessage(failure));
      }
      const displayName = name.trim();
      if (displayName) await updateProfile(credential.user, { displayName }).catch(() => undefined);
      // Save this device's buyer key right away so a confirmed account keeps the orders placed as a guest.
      await saveProfile(credential.user, { bazaarBuyerKey: buyerKey(), ...(displayName ? { fullName: displayName } : {}) }).catch(() => undefined);
      await sendEmailVerification(credential.user, actionCodeSettings()).catch(() => undefined);
    },
    async signInWithGoogle() {
      if (!firebaseAuth) throw new Error("Accounts are not set up for this bazaar.");
      try {
        await signInWithGoogle();
      } catch (failure) {
        throw new Error(authErrorMessage(failure));
      }
    },
    async signOut() {
      if (!firebaseAuth) return;
      linked.current = null;
      await firebaseSignOut(firebaseAuth).catch(() => undefined);
      // Next time the bazaar is opened, this buyer is offered an account again.
      rememberAskedToSignIn(false);
      // The account's buyer key must not stay behind on a shared phone: the next guest gets a fresh one,
      // and this buyer's orders come back by signing in again.
      forgetBuyerKey();
    },
    async resetPassword(email) {
      if (!firebaseAuth) throw new Error("Accounts are not set up for this bazaar.");
      try {
        await sendPasswordResetEmail(firebaseAuth, email.trim(), actionCodeSettings());
      } catch (failure) {
        throw new Error(authErrorMessage(failure));
      }
      return "If an account exists for this email, a reset link is on its way.";
    },
    async refreshVerification() {
      const user = firebaseAuth?.currentUser;
      if (!user) return false;
      await user.reload();
      if (!user.emailVerified) return false;
      setAccount(bazaarAccountOf(user));
      setPendingEmail("");
      void link(user);
      return true;
    },
    async resendVerification() {
      const user = firebaseAuth?.currentUser;
      if (!user) throw new Error("Sign in again to get a new confirmation link.");
      try {
        await sendEmailVerification(user, actionCodeSettings());
      } catch (failure) {
        throw new Error(authErrorMessage(failure));
      }
      return "Confirmation email sent again.";
    },
    rememberBuyer(next) {
      const user = firebaseAuth?.currentUser;
      if (!user || !account) return;
      const profile: SavedBuyer = { name: next.name, phone: next.phone, address: next.address, pincode: next.pincode, place: next.place };
      // Best effort: a failed sync must never block an order that is already placed.
      void saveProfile(user, { bazaarBuyer: profile }).catch(() => undefined);
    },
  }), [account, pendingEmail, ready, link]);

  return <BazaarAuthContext.Provider value={value}>{children}</BazaarAuthContext.Provider>;
}
