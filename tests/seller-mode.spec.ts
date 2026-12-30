import { expect, test } from "@playwright/test";
import { enterAsGuest, watchErrors } from "./helpers";

const SHOTS = process.env.SHOT_DIR;

test("farmer ⇄ seller slider: growth animation, seller onboarding, studio dashboard", async ({ page }) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  await enterAsGuest(page, "today");
  await page.getByRole("radio", { name: "Seller mode" }).click();
  const growth = page.getByRole("status", { name: "Kisaan Bazaar · Seller Studio" });
  await expect(growth).toBeVisible();
  if (SHOTS) {
    await page.waitForTimeout(1600);
    await page.screenshot({ path: `${SHOTS}/growth-1.png` });
    await page.waitForTimeout(1300);
    await page.screenshot({ path: `${SHOTS}/growth-2.png` });
  }
  await expect(page.getByRole("heading", { name: "Sell straight to buyers — keep 92%" })).toBeVisible({ timeout: 10_000 });

  // Verify the seller (test values: checksum-valid fake Aadhaar, public SBI IFSC).
  await page.getByLabel("Seller mobile number").fill("9876500011");
  await page.getByLabel("Village").fill("Sanwer");
  await page.getByRole("button", { name: "Save profile" }).click();
  await page.getByLabel("Aadhaar number").fill("234567890124");
  await page.getByRole("checkbox").first().check();
  await page.getByRole("button", { name: "Send OTP" }).click();
  // The OTP is generated per attempt and shown on screen (no UIDAI AUA licence yet),
  // so read it back rather than assuming a fixed code.
  await page.getByLabel("Aadhaar OTP").fill(await page.getByTestId("demo-otp").innerText());
  await page.getByRole("button", { name: "Verify OTP" }).click();
  await page.getByLabel("IFSC").fill("SBIN0000001");
  await expect(page.getByText(/State Bank of India/i)).toBeVisible({ timeout: 20_000 });
  await page.getByLabel("Account number", { exact: true }).fill("123456789012");
  await page.getByLabel("Confirm account number").fill("123456789012");
  await page.getByRole("button", { name: "Verify bank account" }).click();

  await expect(page.getByText("Your shop today")).toBeVisible();
  await expect(page.getByText("Sales today")).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/seller-dashboard.png`, fullPage: true });
  await page.getByRole("navigation", { name: "Seller sections" }).getByRole("button", { name: "Payouts" }).click();
  await expect(page.getByText("Commission (8%)")).toBeVisible();
  await page.getByRole("navigation", { name: "Seller sections" }).getByRole("button", { name: "Insights" }).click();
  await expect(page.getByText(/What buyers near you are buying/)).toBeVisible();

  await page.getByRole("radio", { name: "Farmer mode" }).click();
  await expect(page.getByText("This week on your farm")).toBeVisible();
  errors.assertClean();
});
