import { Capacitor } from "@capacitor/core";

/**
 * Where Firebase email links (confirm sign-up, reset password) should land.
 * The Android app is served from https://localhost, which a phone browser can't
 * open, so there we let Firebase use the project's default continue URL instead.
 */
export const authRedirectUrl = () => (Capacitor.isNativePlatform() ? undefined : window.location.origin);

/** Settings for Firebase's hosted email-action page, returning to this app afterwards. */
export function actionCodeSettings() {
  const url = authRedirectUrl();
  return url ? { url, handleCodeInApp: false } : undefined;
}

/** At least 8 characters with a letter and a number (Firebase also enforces its own minimum). */
export function passwordProblem(password: string) {
  if (password.length < 8) return "Use at least 8 characters for your password.";
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return "Use both letters and numbers in your password.";
  return null;
}

/** The `auth/...` code of a Firebase failure, or "" for other errors. */
export function authErrorCode(error: unknown): string {
  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
  return typeof code === "string" ? code : "";
}

/** Farmer-friendly text for a Firebase Auth failure. */
export function authErrorMessage(error: unknown): string {
  const code = authErrorCode(error);
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Wrong email or password. If you just created your account, open the confirmation email first.";
    case "auth/email-already-in-use":
      return "This email already has an account. Sign in instead, or reset your password.";
    case "auth/weak-password":
      return "Choose a stronger password: at least 8 characters, mixing letters and numbers.";
    case "auth/invalid-email":
    case "auth/missing-email":
      return "That email address doesn't look valid.";
    case "auth/missing-password":
      return "Enter your password.";
    case "auth/user-disabled":
      return "This account has been blocked. Ask the administrator, or continue as a guest.";
    case "auth/network-request-failed":
      return "Can't reach the account service. Check your internet connection and try again, or continue as a guest.";
    case "auth/too-many-requests":
      return "Too many attempts. Wait a few minutes, then try again.";
    case "auth/operation-not-allowed":
      return "That sign-in method is turned off for this app. Ask the administrator, or continue as a guest.";
    case "auth/account-exists-with-different-credential":
      return "This email already has an account with a different sign-in method. Sign in the way you did before.";
    case "auth/credential-already-in-use":
      return "This Google account is already linked to another login.";
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
    case "auth/user-cancelled":
      return "Google sign-in was closed before finishing. Try again.";
    case "auth/popup-blocked":
      return "Your browser blocked the Google sign-in window. Allow pop-ups and try again.";
    case "auth/unauthorized-domain":
      return "This website's address isn't allowed for sign-in yet. Add it under Firebase Authentication → Settings → Authorized domains.";
    case "auth/expired-action-code":
    case "auth/invalid-action-code":
      return "That email link has expired or was already used. Request a new one.";
    case "auth/requires-recent-login":
      return "Please sign in again, then try that once more.";
    case "auth/internal-error":
      return "Something went wrong. Please try again.";
    default:
      return error instanceof Error && error.message ? error.message : "Something went wrong. Please try again.";
  }
}
