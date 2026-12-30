import { expect, test } from "@playwright/test";
import { enterAsGuest, enterBazaar, watchErrors } from "./helpers";

// A checksum-valid test number (Verhoeff) — not anyone's real Aadhaar.
const TEST_AADHAAR = "234567890124";

test("farmer KYC + listing → wholesale buyer negotiates and orders → farmer packs it", async ({ page }) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);

  // --- Farmer: KYC and a listing with bulk slabs ---
  await enterAsGuest(page, "sell");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sell direct to buyers");
  await page.getByLabel("Seller mobile number").fill("9876500001");
  await page.getByLabel("Village").fill("Sanwer");
  await page.getByRole("button", { name: "Save profile" }).click();
  await page.getByLabel("Aadhaar number").fill("234567890125");
  await page.getByRole("checkbox").first().check();
  await page.getByRole("button", { name: "Send OTP" }).click();
  await expect(page.getByRole("alert")).toContainText("typo");
  await page.getByLabel("Aadhaar number").fill(TEST_AADHAAR);
  await page.getByRole("button", { name: "Send OTP" }).click();
  // The OTP is generated per attempt and shown on screen (no UIDAI AUA licence yet),
  // so read it back rather than assuming a fixed code.
  await page.getByLabel("Aadhaar OTP").fill(await page.getByTestId("demo-otp").innerText());
  await page.getByRole("button", { name: "Verify OTP" }).click();
  await expect(page.getByText(/XXXX XXXX 0124/)).toBeVisible();
  await page.getByLabel("IFSC").fill("SBIN0000001");
  await expect(page.getByText(/State Bank of India/i)).toBeVisible({ timeout: 20_000 });
  await page.getByLabel("Account number", { exact: true }).fill("123456789012");
  await page.getByLabel("Confirm account number").fill("123456789012");
  await page.getByRole("button", { name: "Verify bank account" }).click();
  await expect(page.getByRole("button", { name: "List produce" })).toBeVisible();

  await page.getByRole("button", { name: "List produce" }).click();
  const editor = page.getByRole("form", { name: "Listing editor" });
  await editor.getByLabel("Listing crop").selectOption("Soybean");
  await editor.getByLabel("Listing name").fill("Soybean JS-20-34 (test lot)");
  await editor.getByLabel("Available quantity").fill("60");
  await editor.getByLabel("List price").fill("5600");
  await editor.getByLabel("Floor price").fill("4900");
  await editor.getByRole("button", { name: "Suggest slabs" }).click();
  await editor.getByRole("button", { name: "Publish on Kisaan Bazaar" }).click();
  await expect(page.getByText("Soybean JS-20-34 (test lot)")).toBeVisible();

  // --- Wholesale buyer: find it, negotiate, check out ---
  await enterBazaar(page);
  await page.getByRole("radio", { name: "Wholesale · 10 qtl+" }).click();
  await page.getByLabel("Search the bazaar").fill("test lot");
  await page.getByRole("button", { name: "Soybean JS-20-34 (test lot)", exact: true }).click();
  await page.getByRole("button", { name: /10 quintal · wholesale/ }).click();
  await expect(page.getByText("Wholesale buyer")).toBeVisible();
  await page.getByRole("button", { name: /Make an offer/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Your name / business").fill("Test Traders");
  await dialog.getByLabel("Offer mobile number").fill("9876500002");
  await dialog.getByLabel("Your offer price").fill("4000");
  await dialog.getByRole("button", { name: "Send offer" }).click();
  await expect(dialog.getByText(/Kisaan Bazaar: ₹/).first()).toBeVisible();
  await dialog.getByRole("button", { name: /^Accept ₹/ }).click();
  await expect(dialog.getByRole("status")).toContainText("Deal agreed");
  const agreed = Number((await dialog.getByRole("status").textContent())!.match(/₹([\d,]+)/)![1].replace(/,/g, ""));
  expect(agreed).toBeGreaterThanOrEqual(4900); // never below the farmer's floor
  await dialog.getByRole("button", { name: /my offers/ }).click();
  await page.getByRole("button", { name: /^Check out/ }).click();
  await expect(page.getByText(/Deal · 10 quintal/)).toBeVisible();
  await page.getByRole("button", { name: /Checkout/ }).click();
  await page.getByLabel("Your name").fill("Test Traders");
  await page.getByLabel("Mobile number").fill("9876500002");
  await page.getByRole("radio", { name: /Pick up at the farm/ }).click();
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByText(/^Order KB-/)).toBeVisible();
  const orderPage = page.url();
  // The pickup code stays hidden until the buyer has photographed the produce at the farm.
  await expect(page.getByText("Photograph the produce at the farm to see your code")).toBeVisible();
  const photo = { name: "produce.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") };

  // --- Farmer sees the order, packs it and photographs the handover ---
  await page.goto("/#/sell");
  await page.getByRole("radio", { name: "Orders" }).click();
  await expect(page.getByText(/Test Traders/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("wholesale").first()).toBeVisible();
  await page.getByRole("button", { name: "Mark packed" }).click();
  await expect(page.getByText("packed", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Buyer collected" })).toBeDisabled();
  await page.locator("label", { hasText: "Photo at handover" }).locator("input[type=file]").setInputFiles(photo);
  await expect(page.getByText("Handover photo saved")).toBeVisible();

  // --- Buyer at the farm: photographs the produce, then the code appears ---
  await page.goto(orderPage);
  await page.locator("label", { hasText: "Take photo" }).locator("input[type=file]").setInputFiles(photo);
  const pickupCode = (await page.getByLabel("Pickup code").textContent())!.trim();
  expect(pickupCode).toMatch(/^\d{6}$/);

  // --- Farmer enters the buyer's code and closes the pickup ---
  await page.goto("/#/sell");
  await page.getByRole("radio", { name: "Orders" }).click();
  await expect(page.getByText(/Test Traders/)).toBeVisible({ timeout: 15_000 });
  await page.getByLabel("Pickup code").fill(pickupCode);
  await page.getByRole("button", { name: "Buyer collected" }).click();
  await expect(page.getByText("delivered", { exact: true })).toBeVisible();
  errors.assertClean();
});
