// Снимки для README. Изолированный профиль и тестовые данные без подписки.
import { chromium } from "playwright";
import path from "node:path";
import fs from "node:fs";
import { defaults } from "./shared/settings.js";
const ext = path.resolve("dist/chrome");
const dir = "docs/screenshots";
fs.mkdirSync(dir, { recursive: true });
const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  locale: "ru-RU",
  deviceScaleFactor: 2,
  viewport: { width: 480, height: 592 },
  args: [
    "--disable-extensions-except=" + ext,
    "--load-extension=" + ext,
    "--host-resolver-rules=MAP * ~NOTFOUND",
  ],
});
try {
  const worker =
    ctx.serviceWorkers()[0] ||
    (await ctx.waitForEvent("serviceworker", { timeout: 10000 }));
  const page = await ctx.newPage();
  const list = [
    ["Хельсинки", "hel", 48],
    ["Стокгольм", "sto", 71],
    ["Варшава", "waw", 58],
    ["Амстердам", "ams", 163],
    ["Франкфурт", "fra", null],
  ].map(([name, code, latencyMs], i) => ({
    name,
    type: "vless",
    host: code + ".example.org",
    port: 443,
    favorite: i < 2,
    health: {
      alive: latencyMs !== null,
      latencyMs,
      exitIp: latencyMs ? "192.0.2." + (10 + i) : "",
    },
  }));
  const settings = {
    ...defaults,
    mode: "allow",
    domains: ["example.org", "*.example.org", "api.ipify.org"],
  };
  const url = (file) => new URL(file, worker.url()).href;
  await page.goto(url("/popup/popup.html"));
  await page.waitForSelector("#count:not(:empty)");
  for (const mode of ["light", "dark"]) {
    const enabled = mode === "dark";
    await page.emulateMedia({ colorScheme: mode });
    const state = {
      list,
      settings: enabled ? settings : defaults,
      enabled,
      protected: enabled,
      selected: enabled ? 0 : 1,
      queue: [],
      ip: enabled ? list[0].health.exitIp : "",
      auto: enabled,
      localPort: enabled ? 51820 : null,
    };
    await page.evaluate((state) => chrome.storage.local.set({ state }), state);
    await page.waitForSelector('#toggle[aria-checked="' + enabled + '"]');
    await page.waitForSelector('.favorite[aria-pressed="true"]');
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(200);
    await page.screenshot({ path: dir + "/popup-" + mode + ".png" });
  }
  await page.setViewportSize({ width: 680, height: 1000 });
  await page.goto(url("/options/options.html"));
  await page.waitForFunction(
    () => document.querySelector("#mode").value === "allow",
  );
  await page.evaluate(() => document.fonts.ready);
  await page.locator("form .panel").screenshot({ path: dir + "/routing.png" });
} finally {
  await ctx.close();
}
