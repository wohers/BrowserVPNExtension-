// Временный профиль с синтетическими данными. Запросов к серверам нет.
import { chromium } from "playwright";
import path from "node:path";
import assert from "node:assert/strict";
const ext = path.resolve("dist/chrome");
const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  viewport: { width: 480, height: 592 },
  colorScheme: "dark",
  args: [
    "--disable-extensions-except=" + ext,
    "--load-extension=" + ext,
    "--host-resolver-rules=MAP * ~NOTFOUND",
  ],
});
try {
  const worker =
    ctx.serviceWorkers()[0] ||
    (await ctx.waitForEvent("serviceworker", { timeout: 8000 }));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.error(e.message));
  await page.goto(new URL("/popup/popup.html", worker.url()).href);
  await page.waitForSelector("#count:not(:empty)");
  const init = await page.evaluate(
    async () => (await chrome.storage.local.get("state")).state,
  );
  const list = Array.from({ length: 9 }, (_, i) => ({
    type: "vless",
    name: "🇫🇮 Финляндия #" + [27, 9, 10, 15, 17, 13, 1, 5, 12][i] + " ⚡️",
    host: "fi-" + (i + 1) + ".example.org",
    port: 8443,
    health: {
      alive: i !== 2,
      exitIp: "192.0.2." + (14 + i),
      latencyMs: [822, 5499, null, 108, 352, 251, 400, 146, 89][i],
    },
  }));
  const update = async (data) => {
    await page.evaluate((state) => chrome.storage.local.set({ state }), {
      ...init,
      list,
      ...data,
    });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(220);
  };
  const verify = async (label) => {
    const metrics = await page.evaluate(() => {
      const outside = [
        ...document.querySelectorAll("button,select,input,footer,#list"),
      ]
        .filter(
          (el) => !el.closest("#list button") && el.getClientRects().length,
        )
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return (
            r.left < 0 ||
            r.top < 0 ||
            r.right > innerWidth ||
            r.bottom > innerHeight
          );
        })
        .map((x) => x.id);
      const scroller = document.querySelector("#list");
      return {
        outside,
        w: document.documentElement.scrollWidth,
        h: document.documentElement.scrollHeight,
        list: scroller.clientHeight,
        overflow: scroller.scrollWidth - scroller.clientWidth,
      };
    });
    console.log(label, metrics);
    if (!process.argv.includes("--before")) {
      assert.deepEqual(metrics.outside, []);
      assert(
        metrics.w <= 480 &&
          metrics.h <= 592 &&
          metrics.overflow <= 0 &&
          metrics.list >= 44,
      );
    }
  };
  await update({});
  await page.selectOption("#format", "text");
  await page.screenshot({
    path: process.argv.includes("--before") ? "before.png" : "popup-dark.png",
  });
  await verify("dark");
  if (!process.argv.includes("--before")) {
    const order = [8, 3, 7, 5, 4, 6, 0, 1, 2];
    assert.deepEqual(
      await page
        .locator(".server")
        .evaluateAll((rows) => rows.map((r) => Number(r.dataset.index))),
      order,
    );
    assert.deepEqual(
      await page
        .locator("#active option")
        .evaluateAll((rows) => rows.map((r) => Number(r.value))),
      order,
    );
    assert.equal(await page.inputValue("#active"), "0");
    const star = page.locator('.favorite[data-index="2"]');
    await star.click();
    await page.waitForSelector(
      '.server-item:first-child .favorite[data-index="2"][aria-pressed="true"]',
    );
    assert.equal(await page.inputValue("#active"), "0");
    await page.reload();
    await page.waitForSelector(
      '.server-item:first-child .favorite[data-index="2"][aria-pressed="true"]',
    );
    assert.equal(
      await page.locator("#active option").first().getAttribute("value"),
      "2",
    );
    await star.click();
    await page.waitForSelector(
      '.server-item:last-child .favorite[data-index="2"][aria-pressed="false"]',
    );
    await page.selectOption("#active", { index: 0 });
    await page.waitForSelector('.server[data-index="8"][aria-pressed="true"]');
    await page.locator('.server[data-index="3"]').click();
    await page.waitForSelector('.server[data-index="3"][aria-pressed="true"]');
    assert.equal(await page.inputValue("#active"), "3");
    await page.emulateMedia({ colorScheme: "light" });
    list[3].favorite = true;
    await update({
      selected: 8,
      enabled: true,
      protected: true,
      auto: true,
      ip: "192.0.2.14",
      localPort: 52011,
    });
    await page.screenshot({ path: "popup-light.png" });
    await verify("light");
    list[0].name = "Длинное название ".repeat(8);
    list[0].host = "longhost".repeat(30) + ".test";
    await page.selectOption("#format", "xray");
    await update({
      ip: "2001:0db8:0123:4567:89ab:cdef:0000:0001",
      source: "test",
      updatedAt: Date.now(),
      warning: "Обратите внимание. ".repeat(20),
      error: "Сетевая ошибка. ".repeat(20),
    });
    await verify("stress");
    await page.screenshot({ path: "stress.png" });
    await update({ list: [] });
    await verify("empty");
  }
} finally {
  await ctx.close();
}
