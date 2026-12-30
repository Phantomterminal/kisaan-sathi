import { expect, test, type Page } from "@playwright/test";
import { enterAsGuest, watchErrors } from "./helpers";

// Compare with the device screen: mobile Chrome widens innerWidth itself when content overflows.
const noHorizontalOverflow = async (page: Page) =>
  expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, window.innerWidth) - screen.width)).toBeLessThanOrEqual(0);

test("mobile dock, all-sections sheet, location and bot", async ({ page }) => {
  const errors = watchErrors(page);
  await enterAsGuest(page);
  const dock = page.getByRole("navigation", { name: "Quick sections" });
  await expect(page.getByText("Season progress")).toBeVisible();
  await expect(page.getByText(/Humidity/).first()).toBeVisible({ timeout: 40_000 });
  await noHorizontalOverflow(page);
  await dock.getByRole("button", { name: "Scan" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Instant disease & weed diagnosis");
  await dock.getByRole("button", { name: "Mandi" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Live mandi rates");
  await dock.getByRole("button", { name: "Calendar" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Crop planner & care calendar");

  for (const [label, heading] of [["Yield", "Yield prediction"], ["Irrigation", "Water planner"], ["Micro-Climate", "Micro-climate forecast"], ["Schemes", "Government scheme matcher"], ["Insurance", "Crop insurance analyzer"], ["Pro", "Kisaan Sathi Pro"], ["My Farm", "Your farm profile"], ["Kisaan Sathi Bot", "Talk to Kisaan Sathi"]]) {
    await dock.getByRole("button", { name: "All sections" }).click();
    await page.getByRole("navigation", { name: "All sections" }).getByRole("button", { name: label }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
    await noHorizontalOverflow(page);
  }
  await dock.getByRole("button", { name: "All sections" }).click();
  await page.getByRole("button", { name: "Close menu" }).click();
  await dock.getByRole("button", { name: "Today" }).click();
  await page.getByRole("button", { name: "Farm location", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Farm location" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();

  await page.getByRole("button", { name: "Ask Kisaan Sathi" }).click();
  const panel = page.getByRole("complementary", { name: "Kisaan Sathi Bot" });
  await panel.getByLabel("Message Kisaan Sathi Bot").fill("open irrigation");
  await panel.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Water planner");

  await noHorizontalOverflow(page);
  errors.assertClean();
});
