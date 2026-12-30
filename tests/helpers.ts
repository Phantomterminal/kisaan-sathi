import { expect, type Page } from "@playwright/test";

// Network failures of third-party data providers are expected on restricted
// networks (the app falls back gracefully); anything else is a real error.
const tolerated = [/Failed to load resource/i, /net::ERR_/i, /ERR_CONNECTION/i];

export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error" && !tolerated.some((pattern) => pattern.test(message.text()))) errors.push(`console: ${message.text()}`);
  });
  return {
    assertClean: () => expect(errors, errors.join("\n")).toEqual([]),
  };
}

export async function enterAsGuest(page: Page, route = "today", settings: Record<string, unknown> = {}) {
  await page.goto("/");
  await page.evaluate((stored) => {
    localStorage.clear();
    localStorage.setItem("kisaansathi:guest", JSON.stringify({ name: "Swastik" }));
    // Skip first-run setup and use the sample farm (Indore, MP) the tests are written against.
    localStorage.setItem("kisaansathi:guest:onboarded", JSON.stringify("demo"));
    localStorage.setItem("kisaansathi:settings", JSON.stringify({ speakReplies: false, ...stored }));
  }, settings);
  await page.goto(`/#/${route}`);
  await page.reload();
  await expect(page.getByRole("button", { name: "Kisaan Sathi home" })).toBeVisible();
}

/** A JPEG of a leaf with brown lesions, drawn in the browser so no fixture file is needed. */
export async function leafPhoto(page: Page) {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 300;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#eeeeee";
    context.fillRect(0, 0, 400, 300);
    context.fillStyle = "#3c8c3c";
    context.beginPath();
    context.ellipse(200, 150, 170, 100, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#5a3a1e";
    for (let index = 0; index < 18; index += 1) {
      context.beginPath();
      context.arc(80 + (index % 6) * 48, 100 + Math.floor(index / 6) * 45, 16, 0, Math.PI * 2);
      context.fill();
    }
    return canvas.toDataURL("image/jpeg", 0.9);
  });
  return Buffer.from(dataUrl.split(",")[1], "base64");
}

/**
 * With Firebase accounts configured the bazaar offers a signed-out buyer an
 * account as soon as they arrive. These flows are about shopping, so the offer
 * is waved off — without the keys (as in tests) there is nothing to wave off and this is a no-op.
 */
export async function dismissBazaarSignIn(page: Page) {
  const guest = page.getByRole("button", { name: "Keep shopping as a guest" });
  await guest.click({ timeout: 6000 }).catch(() => undefined);
  await expect(guest).toBeHidden();
}

/** Opens Kisaan Bazaar as a guest buyer. */
export async function enterBazaar(page: Page, path = "/#/bazaar") {
  await page.goto(path);
  await dismissBazaarSignIn(page);
}
