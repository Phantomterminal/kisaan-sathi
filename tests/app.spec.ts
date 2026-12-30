import { expect, test, type Page } from "@playwright/test";
import { enterAsGuest, leafPhoto, watchErrors } from "./helpers";

const sections = (page: Page) => page.getByRole("navigation", { name: "Sections" });
const result = (page: Page) => page.locator('section[aria-live="polite"] h2');

test.describe("Sign-in screen", () => {
  test("is guest-only without Firebase keys and enters guest mode", async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto("/");
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await expect(page.getByRole("heading", { name: "Sign in to your farm" })).toBeVisible();
    // The e2e run blanks the Firebase keys, so the email/password form and Google button stay hidden.
    await expect(page.getByText("Accounts are not configured on this server")).toBeVisible();
    await expect(page.getByRole("radio")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Continue with Google" })).toHaveCount(0);
    await page.getByLabel("Your name for guest mode").fill("Ramesh");
    await page.getByRole("button", { name: /Continue as guest/ }).click();
    // A new guest goes through first-run setup; the demo farm skips it.
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Ramesh");
    await page.getByRole("button", { name: /Open the demo farm/ }).click();
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Exit guest mode" }).click();
    await expect(page.getByRole("heading", { name: "Sign in to your farm" })).toBeVisible();
    errors.assertClean();
  });
});

test.describe("App shell", () => {
  test("every section opens from the navigation bar", async ({ page }) => {
    const errors = watchErrors(page);
    await enterAsGuest(page);
    const expected: [string, string][] = [
      ["Crop Scan", "Instant disease & weed diagnosis"], ["Yield", "Yield prediction"], ["Irrigation", "Water planner"],
      ["Micro-Climate", "Micro-climate forecast"], ["Mandi", "Live mandi rates"], ["Schemes", "Government scheme matcher"],
      ["Planner", "Crop planner & care calendar"], ["Kisaan Sathi Bot", "Talk to Kisaan Sathi"], ["Today", "Swastik"],
    ];
    for (const [button, heading] of expected) {
      await sections(page).getByRole("button", { name: button, exact: true }).click();
      await expect(page.getByRole("heading", { level: 1 })).toContainText(heading);
    }
    errors.assertClean();
  });

  test("theme, language, alerts, account menu and location picker", async ({ page }) => {
    const errors = watchErrors(page);
    await enterAsGuest(page);
    await page.getByRole("button", { name: "Switch to light theme" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.getByRole("button", { name: "Switch to dark theme" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

    await page.getByRole("button", { name: "Switch app language" }).click();
    await expect(sections(page).getByRole("button", { name: "मंडी" })).toBeVisible();
    await page.getByRole("button", { name: "Switch app language" }).click();
    await expect(sections(page).getByRole("button", { name: "Mandi" })).toBeVisible();

    await page.getByRole("button", { name: /^Alerts \(/ }).click();
    await expect(page.getByRole("menu")).toContainText("Alerts");
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "My Farm" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your farm profile");

    await page.getByRole("button", { name: /^Farm location:/ }).click();
    const dialog = page.getByRole("dialog", { name: "Farm location" });
    await dialog.getByLabel("State / UT").selectOption({ label: "Maharashtra" });
    await dialog.getByLabel("District").selectOption("Pune");
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(page.getByRole("button", { name: /^Farm location: Pune, Maharashtra/ })).toBeVisible();

    await page.getByRole("button", { name: /^Farm location:/ }).click();
    await page.getByRole("button", { name: "Use my GPS location" }).click();
    await expect(page.getByRole("dialog").getByRole("status")).toContainText(/GPS locked|Could not|denied/);
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    errors.assertClean();
  });
});

test.describe("Today dashboard", () => {
  test("tiles and quick actions route correctly", async ({ page }) => {
    const errors = watchErrors(page);
    await enterAsGuest(page);
    await expect(page.getByText("Season progress")).toBeVisible();
    await expect(page.getByText("Soybean").first()).toBeVisible();
    const tiles: [RegExp, string][] = [[/^Irrigation ·/, "Water planner"], [/Next spray window/, "Micro-climate forecast"], [/Mandi · /, "Live mandi rates"], [/Government schemes/, "Government scheme matcher"]];
    for (const [tile, heading] of tiles) {
      await page.getByRole("button", { name: tile }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
      await page.goBack();
    }
    await page.getByRole("button", { name: "Manage" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your farm profile");
    await page.goBack();
    await page.getByRole("button", { name: "Call Sathi" }).click();
    await expect(page.getByRole("dialog", { name: "Sathi Call" })).toBeVisible();
    await page.getByRole("button", { name: "End call" }).click();
    await expect(page.getByRole("dialog", { name: "Sathi Call" })).toHaveCount(0);
    await page.getByRole("button", { name: "Scan a crop" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Instant disease & weed diagnosis");
    errors.assertClean();
  });

  test("weather loads from a live provider", async ({ page }) => {
    await enterAsGuest(page);
    await expect(page.getByText(/Humidity/).first()).toBeVisible({ timeout: 40_000 });
    await expect(page.getByRole("button", { name: /Open-Meteo|MET Norway/ })).toBeVisible();
  });
});

test.describe("Crop Scan", () => {
  test("samples, treatment tabs, spray calculator and history", async ({ page }) => {
    const errors = watchErrors(page);
    await enterAsGuest(page, "scan");
    await page.getByLabel("Crop in the photo").selectOption("Tomato");

    await page.getByRole("button", { name: "Spotted leaf" }).click();
    await expect(result(page)).toContainText(/Leaf spots — possible early blight/);
    await page.getByRole("radio", { name: "Chemical" }).click();
    await expect(page.getByText("Mancozeb 75% WP")).toBeVisible();
    await page.getByLabel("Area (acres)").fill("2");
    await page.getByLabel("Water per acre (L)").fill("200");
    await expect(page.getByText("total product")).toBeVisible();
    await expect(page.getByText("1000 g")).toBeVisible();
    await expect(page.getByText("25", { exact: true })).toBeVisible();
    await page.getByRole("radio", { name: "Organic" }).click();
    await expect(page.getByText("Neem oil 1500 ppm")).toBeVisible();

    await page.getByRole("button", { name: "Yellowing leaf" }).click();
    await expect(result(page)).toContainText(/Yellowing/);
    await page.getByRole("button", { name: "Healthy leaf" }).click();
    // The offline colour check never declares a leaf healthy; it can only find nothing obvious.
    await expect(result(page)).toHaveText("No obvious problem found (basic check)");
    await page.getByRole("button", { name: "Weedy patch" }).click();
    await expect(result(page)).toContainText(/weed cover/);
    await expect(page.getByRole("radio", { name: "Weed ID" })).toHaveAttribute("aria-checked", "true");

    await expect(page.getByRole("heading", { name: "Recent scans" })).toBeVisible();
    await page.locator("section").filter({ hasText: "Recent scans" }).getByRole("button", { name: /No obvious problem found/ }).click();
    await expect(result(page)).toHaveText("No obvious problem found (basic check)");
    await page.getByRole("button", { name: "Clear" }).click();
    await expect(page.getByText("No scan yet")).toBeVisible();
    errors.assertClean();
  });

  test("upload, drop-zone validation, live camera and bot hand-off", async ({ page }) => {
    const errors = watchErrors(page);
    await enterAsGuest(page, "scan");
    await page.getByRole("radio", { name: "Disease & pests" }).click();
    await page.getByTestId("scan-file").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(page.getByRole("alert")).toContainText("Please choose an image file");
    await page.getByTestId("scan-file").setInputFiles({ name: "leaf.jpg", mimeType: "image/jpeg", buffer: await leafPhoto(page) });
    await expect(result(page)).toContainText(/Leaf spots/);
    await expect(page.getByText("On-device", { exact: true })).toBeVisible();

    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Upload photo" }).click();
    await (await chooser).setFiles({ name: "leaf2.jpg", mimeType: "image/jpeg", buffer: await leafPhoto(page) });
    await expect(result(page)).toContainText(/Leaf spots/);

    await page.getByRole("button", { name: "Live camera" }).click();
    await expect(page.getByLabel("Live camera preview")).toBeVisible();
    await page.waitForFunction(() => (document.querySelector("video") as HTMLVideoElement | null)?.videoWidth);
    await page.getByRole("button", { name: "Capture photo" }).click();
    await expect(result(page)).toBeVisible();

    await page.getByRole("button", { name: "Ask Kisaan Sathi Bot about this" }).click();
    const panel = page.getByRole("complementary", { name: "Kisaan Sathi Bot" });
    await expect(panel).toContainText("scan shows");
    await expect(panel.locator("div.rounded-bl-md").nth(1)).toBeVisible({ timeout: 30_000 });
    errors.assertClean();
  });
});

test.describe("Yield prediction", () => {
  test("inputs change the forecast and AI advice falls back offline", async ({ page }) => {
    const errors = watchErrors(page);
    await enterAsGuest(page, "yield");
    await expect(page.getByText("Predicted yield · Soybean")).toBeVisible();
    await page.getByRole("combobox", { name: "Crop", exact: true }).selectOption("Wheat");
    await expect(page.getByText("Predicted yield · Wheat")).toBeVisible();
    const value = page.locator("p.text-6xl");
    const before = await value.textContent();
    await page.getByRole("radiogroup", { name: "Irrigation method" }).getByRole("radio", { name: "Rainfed" }).click();
    await page.getByRole("radiogroup", { name: "Seed quality" }).getByRole("radio", { name: "Farm-saved" }).click();
    await page.getByRole("radiogroup", { name: "Crop health" }).getByRole("radio", { name: "Severe" }).click();
    await expect(value).not.toHaveText(before ?? "");
    await page.getByLabel("N index").fill("10");
    await page.getByLabel("Area (acres)").fill("3");
    await expect(page.getByText("Total on 3 acres")).toBeVisible();
    await page.getByLabel("Soil type").selectOption("Sandy loam");
    await expect(page.getByText(/Best-practice potential/)).toBeVisible();
    await page.getByRole("button", { name: "Explain with AI" }).click();
    await expect(page.getByText(/rule-based advice/)).toBeVisible({ timeout: 60_000 });
    errors.assertClean();
  });
});

test.describe("Smart irrigation", () => {
  test("moisture sources, settings and plan", async ({ page }) => {
    const errors = watchErrors(page);
    await enterAsGuest(page, "irrigation");
    await expect(page.getByText(/Today's decision/)).toBeVisible();
    await page.getByRole("combobox", { name: "Crop", exact: true }).selectOption({ label: "Onion · 1.5 acres" });
    await expect(page.getByText("Today's decision · Onion")).toBeVisible();
    const sources = page.getByRole("radiogroup", { name: "Moisture source" });
    await sources.getByRole("radio", { name: "My sensor" }).click();
    await page.getByLabel(/Volumetric water content/).fill("15");
    await expect(page.getByText("Moisture: Your sensor")).toBeVisible();
    await expect(page.getByRole("heading", { level: 2 }).first()).toContainText(/Irrigate|Skip|No irrigation/);
    await sources.getByRole("radio", { name: "Hand feel" }).click();
    await page.getByRole("button", { name: /^Wet/ }).click();
    await page.getByRole("button", { name: /^Dry/ }).click();
    await expect(page.getByText("Moisture: Hand-feel test")).toBeVisible();
    await page.getByRole("radiogroup", { name: "Irrigation method" }).getByRole("radio", { name: "Drip" }).click();
    await page.getByLabel(/Pump flow/).fill("450");
    await page.getByRole("combobox", { name: "Soil", exact: true }).selectOption("Sandy loam");
    await page.getByRole("button", { name: "Refresh data" }).click();
    await expect(page.getByText("7-day water balance")).toBeVisible();
    await page.getByRole("button", { name: "Explain with AI" }).click();
    await expect(page.getByText(/rule-based advice/)).toBeVisible({ timeout: 60_000 });
    errors.assertClean();
  });

  test("soybean at maturity is not irrigated", async ({ page }) => {
    await enterAsGuest(page, "irrigation");
    await expect(page.getByText("Stage: Maturity")).toBeVisible();
    await expect(page.getByRole("heading", { level: 2 }).first()).toHaveText("No irrigation needed this week");
  });
});

test.describe("Micro-climate", () => {
  test("GPS lock, refresh, spray windows and advice", async ({ page }) => {
    const errors = watchErrors(page);
    await enterAsGuest(page, "climate");
    await expect(page.getByText("Spray windows")).toBeVisible({ timeout: 40_000 });
    await expect(page.getByText("Fungal disease risk")).toBeVisible();
    await page.getByRole("button", { name: "Use precise GPS" }).click();
    await expect(page.getByRole("status").first()).toContainText(/GPS locked/);
    await expect(page.getByText(/^GPS · 22\.72/)).toBeVisible({ timeout: 40_000 });
    await page.getByRole("button", { name: "Refresh" }).click();
    await expect(page.getByText("7-day forecast")).toBeVisible({ timeout: 40_000 });
    await expect(page.getByText(/30-year normals|Regional estimate/)).toBeVisible({ timeout: 40_000 });
    await page.getByRole("button", { name: "Explain with AI" }).click();
    await expect(page.getByText(/rule-based advice/)).toBeVisible({ timeout: 60_000 });
    errors.assertClean();
  });
});

test.describe("Mandi rates", () => {
  test("crop/district, costs, harvest value and price alerts", async ({ page }) => {
    const errors = watchErrors(page);
    await enterAsGuest(page, "market");
    await expect(page.getByText("Market signal")).toBeVisible();
    await page.getByRole("combobox", { name: "Crop", exact: true }).selectOption("Wheat");
    await page.getByLabel(/District ·/).selectOption("Bhopal");
    await expect(page.getByText("Price near Bhopal")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Wheat · ₹ per quintal" })).toBeVisible();
    await page.getByLabel("Quantity (quintal)").fill("40");
    const firstDistance = page.getByLabel(/^Distance to /).first();
    await firstDistance.fill("150");
    await page.locator("label", { hasText: "Commission %" }).locator("input").fill("3");
    await expect(page.getByText("best", { exact: true })).toBeVisible();

    await page.getByLabel("Target price per quintal").fill("100");
    await page.getByRole("button", { name: "Alert me" }).click();
    await expect(page.getByText("reached")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Alerts \([1-9]/ })).toBeVisible();
    await page.getByRole("button", { name: /^Alerts \(/ }).click();
    await expect(page.getByRole("menu")).toContainText("Wheat reached");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Delete alert Wheat 100" }).click();
    await expect(page.getByText("reached")).toHaveCount(0);
    await page.getByRole("button", { name: "Explain with AI" }).click();
    await expect(page.getByText(/rule-based advice/)).toBeVisible({ timeout: 60_000 });
    errors.assertClean();
  });
});

test.describe("Scheme matcher", () => {
  test("answers change eligibility; filters, documents and links work", async ({ page }) => {
    const errors = watchErrors(page);
    await enterAsGuest(page, "schemes");
    const pmKisan = page.locator("article").filter({ has: page.getByRole("heading", { name: "PM-KISAN" }) });
    await expect(pmKisan).toContainText("Likely eligible");
    await expect(pmKisan.getByRole("link", { name: /Official portal/ })).toHaveAttribute("href", "https://pmkisan.gov.in");
    await page.getByRole("radiogroup", { name: "Land ownership" }).getByRole("radio", { name: "Sharecropper" }).click();
    await expect(pmKisan).toContainText("Not eligible");
    await page.getByRole("radiogroup", { name: "Land ownership" }).getByRole("radio", { name: "Own land" }).click();
    await page.getByLabel("Pay income tax").check();
    await expect(pmKisan).toContainText("Not eligible");
    await page.getByLabel("Pay income tax").uncheck();
    await page.getByLabel("Woman farmer").check();
    await page.getByLabel("Government employee / pensioner").check();
    await page.getByLabel("Government employee / pensioner").uncheck();
    await page.getByLabel("Already have a Kisan Credit Card").check();
    await page.getByRole("spinbutton", { name: "Age" }).fill("38");
    await page.getByRole("combobox", { name: "Category" }).selectOption("sc");
    await page.getByRole("button", { name: "Solar pump" }).click();
    await expect(page.getByRole("button", { name: "Solar pump" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("radio", { name: "Eligible only" }).click();
    await expect(page.locator("article").filter({ hasText: "Not eligible" })).toHaveCount(0);
    await page.getByRole("radio", { name: "All" }).click();
    await pmKisan.getByRole("button", { name: /Show documents/ }).click();
    await pmKisan.getByLabel("Aadhaar (eKYC done)").check();
    await expect(pmKisan.getByRole("button", { name: /Hide documents/ })).toContainText("1/3 ready");
    await page.getByRole("button", { name: "Explain with AI" }).click();
    await expect(page.getByText(/rule-based advice/)).toBeVisible({ timeout: 60_000 });
    errors.assertClean();
  });
});

test.describe("Planner", () => {
  test("recommendations, add crop, calendar tasks and .ics download", async ({ page }) => {
    const errors = watchErrors(page);
    await enterAsGuest(page, "planner");
    await page.getByRole("radiogroup", { name: "Season" }).getByRole("radio", { name: "Kharif" }).click();
    await page.getByRole("radiogroup", { name: "Water availability" }).getByRole("radio", { name: "Low" }).click();
    await page.getByLabel("Area to plant", { exact: true }).fill("3");
    await expect(page.getByText("Best fit").first()).toBeVisible();
    const add = page.getByRole("button", { name: /^Add 3 acres/ }).first();
    const cropName = (await add.locator("xpath=ancestor::article//h3").textContent())?.split(" ")[0] ?? "";
    await add.click();
    await expect(page.getByRole("status")).toContainText(`${cropName} added to your farm`);
    await page.getByLabel("Crop for calendar").selectOption({ index: 1 });
    await page.getByRole("button", { name: "Mark as done" }).first().click();
    await expect(page.getByRole("button", { name: "Done", exact: true }).first()).toHaveAttribute("aria-pressed", "true");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: /Add to phone calendar/ }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^kisaansathi-.*-calendar\.ics$/);
    const content = await (await import("node:fs/promises")).readFile(await file.path(), "utf8");
    expect(content).toContain("BEGIN:VCALENDAR");
    // Sowing, irrigation, scouting, flowering, harvest prep, harvest + at least one fertiliser dose.
    expect(content.match(/BEGIN:VEVENT/g)?.length).toBeGreaterThanOrEqual(7);
    expect(content).toMatch(/Fertiliser/);
    errors.assertClean();
  });
});

test.describe("Kisaan Sathi Bot", () => {
  test("typed questions, voice navigation in English and Hindi, and controls", async ({ page }) => {
    const errors = watchErrors(page);
    await enterAsGuest(page, "assistant", { voice: "en-IN" });
    const input = page.getByLabel("Message Kisaan Sathi Bot");
    await input.fill("weather for next 3 days");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.locator("div.rounded-bl-md").filter({ hasText: /Now \d+°C|Live weather is not available/ })).toBeVisible({ timeout: 40_000 });
    await input.fill("should I irrigate soybean?");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.locator("div.rounded-bl-md").filter({ hasText: /Soybean does not need irrigation|Irrigate Soybean/ })).toBeVisible({ timeout: 40_000 });
    await input.fill("which schemes can I get");
    await input.press("Enter");
    await expect(page.locator("div.rounded-bl-md").filter({ hasText: "Top schemes for you" })).toBeVisible({ timeout: 40_000 });

    await page.getByRole("button", { name: "Read aloud" }).click();
    await expect(page.getByRole("button", { name: "Read aloud" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Read aloud" }).click();
    await page.getByRole("button", { name: "Clear conversation" }).click();
    await expect(page.locator("div.rounded-bl-md")).toHaveCount(1);
    await page.getByRole("button", { name: "Open crop scan" }).click();
    await expect(page).toHaveURL(/#\/scan$/);
    await sections(page).getByRole("button", { name: "Kisaan Sathi Bot" }).click();

    await page.getByLabel("Voice language").selectOption("hi-IN");
    await page.getByLabel("Message Kisaan Sathi Bot").fill("मंडी भाव दिखाओ");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page).toHaveURL(/#\/market$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Live mandi rates");
    await page.getByRole("button", { name: "Ask Kisaan Sathi" }).click();
    const panel = page.getByRole("complementary", { name: "Kisaan Sathi Bot" });
    await expect(panel).toContainText("खोल रहा हूँ");
    await panel.getByLabel("Message Kisaan Sathi Bot").fill("सोयाबीन का मंडी भाव क्या है");
    await panel.getByRole("button", { name: "Send" }).click();
    await expect(panel.locator("div.rounded-bl-md").filter({ hasText: "₹" })).toBeVisible({ timeout: 40_000 });

    await panel.getByRole("button", { name: "Tap to speak" }).click();
    await panel.getByRole("button", { name: /Stop listening|Tap to speak/ }).click();
    errors.assertClean();
  });
});

test.describe("My Farm", () => {
  test("profile edits, crops, settings, export, AI re-check and reset", async ({ page }) => {
    const errors = watchErrors(page);
    await enterAsGuest(page, "farm");
    await page.getByLabel("Your name").fill("Swastik D");
    await page.getByLabel("New crop", { exact: true }).selectOption("Mustard");
    await page.getByLabel("New crop area", { exact: true }).fill("1.5");
    await page.getByRole("button", { name: "Add crop" }).click();
    await expect(page.getByRole("button", { name: "Remove Mustard" })).toBeVisible();
    await page.getByLabel("Mustard area", { exact: true }).fill("2");
    await expect(page.getByText("10 acres", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Remove Mustard" }).click();
    await expect(page.getByRole("button", { name: "Remove Mustard" })).toHaveCount(0);
    await page.getByRole("radiogroup", { name: "Irrigation method" }).getByRole("radio", { name: "Flood" }).click();
    await page.getByLabel("Pump flow (L/min)").fill("350");
    await page.getByLabel("Soil type").selectOption("Alluvial");
    await page.getByLabel("App language", { exact: true }).selectOption("hi");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("आपके खेत की जानकारी");
    await page.getByLabel("App language", { exact: true }).selectOption("ta");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("உங்கள் வயல் விவரம்");
    await page.getByLabel("App language", { exact: true }).selectOption("en");
    await page.getByLabel("Voice & bot language").selectOption("ta-IN");
    await page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio", { name: "Daylight" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.getByLabel("Read bot replies aloud").check();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export my data" }).click();
    expect((await download).suggestedFilename()).toBe("kisaansathi-farm.json");
    await page.getByRole("button", { name: "Re-check connection" }).click();
    await expect(page.getByRole("status").last()).toContainText("No AI model is available on the server.");
    await page.getByRole("button", { name: "Use GPS for exact field" }).click();
    await expect(page.getByText(/GPS locked/)).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Clear GPS" }).click();
    await page.getByRole("button", { name: "Reset farm data" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("button", { name: "Remove Soybean" })).toBeVisible();
    await page.getByRole("button", { name: "Reset farm data" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Reset" }).click();
    await expect(page.getByText("No crops yet. Add your first crop below.")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Your name")).toHaveValue("Swastik D");
    errors.assertClean();
  });
});

test.describe("Server API", () => {
  test("status, offline fallbacks and validation", async ({ request }) => {
    const status = await (await request.get("/api/status")).json();
    expect(status).toMatchObject({ available: false, provider: null, model: null });
    const chat = await request.post("/api/chat", { data: { messages: [{ role: "user", content: "hello" }], language: "Hindi" } });
    expect(chat.ok()).toBeTruthy();
    expect(await chat.json()).toEqual({ offline: true });
    const empty = await request.post("/api/chat", { data: { messages: [] } });
    expect(empty.status()).toBe(400);
    const badImage = await request.post("/api/diagnose", { data: { image: "not-an-image" } });
    expect(badImage.status()).toBe(400);
    const badTopic = await request.post("/api/insight", { data: { topic: "nope" } });
    expect(badTopic.status()).toBe(400);
    expect((await request.get("/api/chat")).status()).toBe(405);
    expect((await request.get("/api/unknown")).status()).toBe(404);
  });
});
