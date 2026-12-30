// Firebase client setup: accounts for the farmer app, Kisaan Bazaar and the admin
// console. Only the public web config reaches this bundle; Firestore and the
// Admin SDK are used exclusively by the server (server/firebase.ts).
import { initializeApp } from "firebase/app";
import { GoogleAuthProvider, getAuth, getRedirectResult, signInWithPopup, signInWithRedirect, type User } from "firebase/auth";

const clean = (value: string | undefined) => value?.trim() ?? "";

const firebaseConfig = {
  apiKey: clean(import.meta.env.VITE_FIREBASE_API_KEY),
  authDomain: clean(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN),
  projectId: clean(import.meta.env.VITE_FIREBASE_PROJECT_ID),
  storageBucket: clean(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET),
  messagingSenderId: clean(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID),
  appId: clean(import.meta.env.VITE_FIREBASE_APP_ID),
};

export const isFirebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId && firebaseConfig.appId);
export const firebaseApp = isFirebaseConfigured ? initializeApp(firebaseConfig) : null;
export const firebaseAuth = firebaseApp ? getAuth(firebaseApp) : null;

export type AccountUser = { uid: string; email: string; name: string; emailVerified: boolean };

/** A small, serialisable view of a Firebase user for React state. */
export function accountOf(user: User | null): AccountUser | null {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email ?? "",
    name: (user.displayName ?? "").trim() || (user.email ?? "").split("@")[0],
    emailVerified: user.emailVerified,
  };
}

function googleProvider() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return provider;
}

/** Finishes a Google redirect sign-in when the browser blocked the popup. */
export async function finishGoogleRedirect() {
  if (!firebaseAuth) return;
  await getRedirectResult(firebaseAuth).catch(() => undefined);
}

/** Opens Google's account chooser in a popup, falling back to a redirect if popups are blocked. */
export async function signInWithGoogle(): Promise<User | null> {
  if (!firebaseAuth) throw new Error("Accounts are not configured on this server.");
  const provider = googleProvider();
  try {
    const credential = await signInWithPopup(firebaseAuth, provider);
    return credential.user;
  } catch (failure) {
    const code = (failure as { code?: string }).code;
    if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment") {
      await signInWithRedirect(firebaseAuth, provider);
      return null;
    }
    throw failure;
  }
}
