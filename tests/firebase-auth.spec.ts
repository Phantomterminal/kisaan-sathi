import { expect, test } from "@playwright/test";
import { authErrorMessage, passwordProblem } from "../src/lib/auth";

// The live Firebase flows (sign-up, confirmation gate, Google sign-in, Firestore writes)
// need real Firebase keys and are verified separately; these tests cover the rules and
// the offline behaviour when the keys are blanked (as in this e2e run).
test.describe("Firebase auth helpers", () => {
  test("password rules require 8+ characters with letters and numbers", () => {
    expect(passwordProblem("short1")).toContain("at least 8");
    expect(passwordProblem("abcdefgh")).toContain("letters and numbers");
    expect(passwordProblem("12345678")).toContain("letters and numbers");
    expect(passwordProblem("farmer1234")).toBeNull();
  });

  test("Firebase error codes become farmer-friendly messages", () => {
    expect(authErrorMessage({ code: "auth/invalid-credential" })).toContain("Wrong email or password");
    expect(authErrorMessage({ code: "auth/email-already-in-use" })).toContain("already has an account");
    expect(authErrorMessage({ code: "auth/weak-password" })).toContain("stronger password");
    expect(authErrorMessage({ code: "auth/user-disabled" })).toContain("blocked");
    expect(authErrorMessage({ code: "auth/too-many-requests" })).toContain("Too many attempts");
    expect(authErrorMessage({ code: "auth/network-request-failed" })).toContain("Check your internet");
    expect(authErrorMessage({ code: "auth/popup-closed-by-user" })).toContain("closed before finishing");
    expect(authErrorMessage({ code: "auth/unauthorized-domain" })).toContain("Authorized domains");
    expect(authErrorMessage({ code: "auth/internal-error" })).toBe("Something went wrong. Please try again.");
    expect(authErrorMessage(new Error("Custom failure"))).toBe("Custom failure");
  });
});

test.describe("Firebase server endpoints without credentials", () => {
  test("account and admin APIs say Firebase is not set up and the market falls back to its file store", async ({ request }) => {
    const profile = await request.get("/api/account/profile");
    expect(profile.status()).toBe(503);
    expect(await profile.json()).toEqual({ error: "Accounts are not set up on this server." });

    const admin = await request.get("/api/admin/me");
    expect(admin.status()).toBe(503);
    expect((await admin.json()).error).toContain("isn't set up");

    const status = await (await request.get("/api/status")).json();
    expect(status.market).toBe(true);
    expect(status.marketStore).toBe("file");
  });
});
