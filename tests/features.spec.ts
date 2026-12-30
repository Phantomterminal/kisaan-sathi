import { expect, test } from "@playwright/test";
import { enterAsGuest, watchErrors } from "./helpers";

test.describe("Onboarding", () => {
  test("new farmer sets up language, location and a crop (area in acres)", async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto("/");
    await page.evaluate(() => {
      localStorage.clear();
      localStorage.setItem("kisaansathi:guest", JSON.stringify({ name: "Ramesh" }));
      localStorage.setItem("kisaansathi:settings", JSON.stringify({ speakReplies: false }));
    });
    await page.reload();
    await expect(page.getByRole("heading", { name: "Namaste, Ramesh!" })).toBeVisible();
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByLabel("State / UT").selectOption({ label: "Maharashtra" });
    await page.getByLabel("District").selectOption("Pune");
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByRole("button", { name: /Open my farm/ })).toBeDisabled();
    // Area is always entered in acres (the land converter handles guntha, bigha and hectare).
    await expect(page.getByLabel("Crop area unit")).toHaveCount(0);
    await page.getByLabel("Crop", { exact: true }).selectOption("Onion");
    await page.getByLabel("Crop area", { exact: true }).fill("1");
    await page.getByRole("button", { name: "Add this crop" }).click();
    await expect(page.getByText(/Onion · 1 acres/)).toBeVisible();
    await page.getByRole("button", { name: /Open my farm/ }).click();
    await expect(page.getByText("This week on your farm")).toBeVisible();
    await expect(page.getByText(/1 acres/).first()).toBeVisible();
    await page.reload();
    await expect(page.getByText("This week on your farm")).toBeVisible();
    errors.assertClean();
  });

  test("visitor opens the demo farm in one tap", async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => {
      localStorage.clear();
      localStorage.setItem("kisaansathi:guest", JSON.stringify({ name: "Judge" }));
    });
    await page.reload();
    await page.getByRole("button", { name: /Open the demo farm/ }).click();
    await expect(page.getByText("Season progress")).toBeVisible();
    await expect(page.getByText(/Soybean/).first()).toBeVisible();
  });
});

test.describe("New tools", () => {
  test("land converter uses the state's bigha", async ({ page }) => {
    const errors = watchErrors(page);
    await enterAsGuest(page);
    await page.getByRole("button", { name: "Convert land units" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Land unit converter" });
    // Demo farm is in Madhya Pradesh: 1 bigha = 12,000 sq ft = 0.275 acre.
    await expect(dialog.getByLabel("Unit", { exact: true })).toHaveValue("bigha");
    await expect(dialog.getByRole("list", { name: "Converted areas" })).toContainText("0.275");
    await dialog.getByLabel("Area", { exact: true }).fill("2.5");
    await dialog.getByLabel("Unit", { exact: true }).selectOption("hectare");
    await expect(dialog.getByRole("list", { name: "Converted areas" })).toContainText("6.18");
    await dialog.getByRole("button", { name: "Done" }).click();
    errors.assertClean();
  });

  test("planner shows the fertiliser schedule and reminders", async ({ page }) => {
    const errors = watchErrors(page);
    await enterAsGuest(page, "planner");
    await expect(page.getByText(/Fertiliser for the season/)).toBeVisible();
    await expect(page.getByText(/DAP/).first()).toBeVisible();
    await expect(page.getByText(/Fertiliser at sowing/).first()).toBeVisible();
    await page.getByLabel("What to remember").fill("Pay KCC interest");
    await page.getByRole("button", { name: "Add reminder" }).click();
    await expect(page.getByText("Pay KCC interest")).toBeVisible();
    await page.getByRole("button", { name: "Delete Pay KCC interest" }).click();
    await expect(page.getByText("Pay KCC interest")).toHaveCount(0);
    errors.assertClean();
  });

  test("insurance: compares plans and recommends the best one for the farm", async ({ page }) => {
    const errors = watchErrors(page);
    await enterAsGuest(page, "insurance");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Crop insurance analyzer");
    const best = page.getByRole("region", { name: "Best plan for you" });
    await expect(best).toContainText("Best for you");
    await expect(page.getByText(/Compare all plans for Soybean/)).toBeVisible();
    await expect(page.getByTestId("plan-pmfby")).toContainText("Available to you");
    // Madhya Pradesh farmers can't use Gujarat's state scheme.
    await expect(page.getByTestId("plan-mksy")).toContainText("Not for you");
    await page.getByRole("radiogroup", { name: "Priority" }).getByRole("radio", { name: "Fast claim" }).click();
    await expect(best).toBeVisible();
    errors.assertClean();
  });

  test("Pro plan: free trial activates without payment", async ({ page }) => {
    const errors = watchErrors(page);
    await enterAsGuest(page, "plans");
    await expect(page.getByText("₹149")).toBeVisible();
    await page.getByRole("button", { name: /Try free for 7 days/ }).click();
    await expect(page.getByText("Kisaan Sathi Pro is active")).toBeVisible();
    await expect(page.getByRole("button", { name: /Try free/ })).toHaveCount(0);
    errors.assertClean();
  });

  test("scan defaults to auto-detecting the crop", async ({ page }) => {
    await enterAsGuest(page, "scan");
    await expect(page.getByLabel("Crop in the photo")).toHaveValue("Auto-detect");
  });
});

test.describe("Sathi agent", () => {
  test("voice-call commands act on the farm, with undo", async ({ page }) => {
    const errors = watchErrors(page);
    await enterAsGuest(page, "today", { voice: "hi-IN" });
    await page.getByRole("button", { name: "Call Sathi" }).click();
    const call = page.getByRole("dialog", { name: "Sathi Call" });
    const say = async (text: string) => {
      await call.getByLabel("Type to Kisaan Sathi").fill(text);
      await call.getByRole("button", { name: "Send" }).click();
    };
    await say("3 bigha gehu me kitna urea lagega");
    await expect(call.getByText(/यूरिया 70 किग्रा/)).toBeVisible();
    await say("कल सुबह 7 बजे यूरिया डालने की याद दिलाना");
    await expect(call.getByText(/रिमाइंडर ·/)).toBeVisible();
    await say("तीन बीघा गेहूं आज बोया");
    await expect(call.getByText(/गेहूं .* जोड़ दी/)).toBeVisible();
    await call.getByRole("button", { name: "End call" }).click();
    await page.goto("/#/planner");
    await expect(page.getByText("यूरिया डालने")).toBeVisible();
    await expect(page.getByLabel("Crop for calendar")).toContainText("Wheat");
    errors.assertClean();
  });

  test("chat command shows an undoable action chip", async ({ page }) => {
    await enterAsGuest(page, "assistant", { voice: "en-IN" });
    await page.getByLabel("Message Kisaan Sathi Bot").fill("remind me to pay KCC interest on 15 november");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText(/Reminder · 15 Nov/)).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await page.goto("/#/planner");
    await expect(page.getByText("pay KCC interest")).toHaveCount(0);
  });
});
