import { expect, test } from "@playwright/test";
import { dismissBazaarSignIn, enterBazaar, watchErrors } from "./helpers";

test.describe("Kisaan Bazaar (buyer marketplace)", () => {
  test("browse, fair price, basket, checkout and live order tracking", async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto("/");
    await page.evaluate(() => {
      localStorage.clear();
      // A household buyer in Sanwer: within 20 km of the Sanwer sample farm.
      localStorage.setItem("kisaansathi:bazaar:buyer", JSON.stringify({ name: "", phone: "", address: "", pincode: "453551", place: "Sanwer, Madhya Pradesh", location: { lat: 22.97, lon: 75.83 } }));
    });
    await enterBazaar(page);
    await expect(page.getByRole("heading", { name: "Fresh from farms near you." })).toBeVisible();
    // Farms beyond 20 km (e.g. Pune) are hidden from household buyers…
    await expect(page.getByText("Sachin Jadhav")).toHaveCount(0);
    // …but wholesale buyers see every farm.
    await page.getByRole("radio", { name: "Wholesale · 10 qtl+" }).click();
    await expect(page.getByText("Sachin Jadhav").first()).toBeVisible();
    await page.getByRole("radio", { name: "Household" }).click();
    await page.getByLabel("Search the bazaar").fill("tomato");
    await page.getByRole("button", { name: "Desi tomatoes", exact: true }).click();
    await expect(page.getByText(/Farmer earns \+\d+%/)).toBeVisible();
    await expect(page.getByText("Aadhaar e-KYC")).toBeVisible();
    await page.getByLabel("quantity", { exact: true }).fill("2");
    await page.getByRole("button", { name: /^Add 2 kg/ }).click();
    await expect(page.getByRole("heading", { name: "Your basket" })).toBeVisible();
    await expect(page.getByText("Goes to the farmers")).toBeVisible();
    await page.getByRole("button", { name: /Checkout/ }).click();
    await page.getByLabel("Your name").fill("Test Buyer");
    await page.getByLabel("Mobile number").fill("12345");
    await page.getByLabel("Delivery address").fill("12 Test Colony, Vijay Nagar");
    await page.getByRole("button", { name: "Place order" }).click();
    await expect(page.getByRole("alert")).toContainText("10-digit mobile");
    await page.getByLabel("Mobile number").fill("9876543210");
    await page.getByRole("button", { name: "Place order" }).click();
    await expect(page.getByText(/^Order KB-/)).toBeVisible();
    await expect(page.getByLabel("Delivery OTP")).toHaveText(/^\d{6}$/);
    await expect(page.getByRole("list", { name: "Order progress" })).toContainText("Farmer confirmed");
    await expect(page.getByRole("img", { name: "Delivery route map" })).toBeVisible();
    await page.getByRole("button", { name: "Your orders" }).click();
    await expect(page.getByRole("button", { name: /^Order KB-/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Basket (0)" })).toBeVisible();
    errors.assertClean();
  });

  test("farmers and buyers can move between the two apps", async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.getByRole("link", { name: /Shop on Kisaan Bazaar/ }).click();
    await expect(page.getByRole("button", { name: "Kisaan Bazaar home" })).toBeVisible();
    await dismissBazaarSignIn(page);
    await page.getByRole("link", { name: /Are you a farmer/ }).click();
    await expect(page.getByRole("heading", { name: /Sign in to your farm|Namaste/ }).first()).toBeVisible();
  });

  test("buyer sets a real delivery location by pincode", async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => localStorage.clear());
    await enterBazaar(page);
    await page.getByRole("button", { name: "Delivery location: not set" }).click();
    await page.getByLabel("Delivery pincode").fill("411001");
    await page.getByRole("button", { name: "Find" }).click();
    await expect(page.getByRole("button", { name: /Delivery location: .*Maharashtra/ })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Set your delivery location")).toHaveCount(0);
  });
});
