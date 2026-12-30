// Локальная подписка. Ускоряем только часы тестового профиля, не интервалы сборки.
import { chromium } from "playwright";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
const id = crypto.randomUUID();
const endpoint = (port) =>
  "vless://" +
  id +
  "@127.0.0.1:" +
  port +
  "?security=reality&type=tcp&sni=example.org&pbk=" +
  "x".repeat(43) +
  "#Demo";
let body = endpoint(1),
  code = 200,
  calls = 0;
const fixture = http.createServer((req, res) => {
  assert(!req.headers["x-hwid"]);
  calls++;
  res.writeHead(code, {
    "content-type": "text/plain",
    "cache-control": "no-store",
  });
  res.end(body);
});
const ext = path.resolve("dist/chrome");
const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  args: [
    "--disable-extensions-except=" + ext,
    "--load-extension=" + ext,
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
  ],
});
try {
  await new Promise((resolve) => fixture.listen(0, "127.0.0.1", resolve));
  const worker =
    ctx.serviceWorkers()[0] ||
    (await ctx.waitForEvent("serviceworker", { timeout: 8000 }));
  const ui = await ctx.newPage();
  await ui.goto(new URL("/popup/popup.html", worker.url()).href);
  await ui.waitForSelector("#count:not(:empty)");
  await ui.selectOption("#format", "xray");
  assert.equal(await ui.isChecked("#hwid"), false);
  await ui.selectOption("#format", "url");
  await ui.fill(
    "#input",
    "http://127.0.0.1:" + fixture.address().port + "/test-secret",
  );
  await ui.click("#load");
  await ui.getByText("Доступно 0 из 1").waitFor({ timeout: 16000 });
  const state = () =>
    ui.evaluate(async () => (await chrome.storage.local.get("state")).state);
  const alarm = () => ui.evaluate(() => chrome.alarms.get("subscription"));
  const first = await state();
  assert.equal(first.sendId, false);
  assert(
    !JSON.stringify(first).includes("test-secret") &&
      !JSON.stringify(first).includes(id),
  );
  assert(
    Math.abs((await alarm()).scheduledTime - first.updatedAt - 21600000) < 1000,
  );
  async function trigger() {
    const count = calls;
    await ui.evaluate(async () => {
      const { state: s } = await chrome.storage.local.get("state");
      s.retryAt = Date.now() - 500;
      await chrome.storage.local.set({ state: s });
      await chrome.alarms.create("subscription", { when: Date.now() + 300 });
    });
    for (let i = 0; i < 120; i++) {
      await delay(100);
      const s = await state();
      if (calls > count && (!s.retryAt || s.retryAt > Date.now())) return s;
    }
    throw Error("Таймер не завершил обновление");
  }
  body = btoa(
    [endpoint(2), endpoint(1), endpoint(3).replace("tcp", "ws")].join("\n"),
  );
  const next = await trigger();
  assert.equal(next.list.length, 2);
  assert.equal(next.selected, 1);
  assert.equal(next.list[1].secret, first.list[0].secret);
  assert(next.warning && next.updatedAt > first.updatedAt);
  assert(!next.queue.length);
  code = 502;
  const failed = await trigger();
  assert.match(failed.updateError, /502/);
  assert.deepEqual(failed.list, next.list);
  assert(failed.retryAt > Date.now());
  code = 200;
  body = endpoint(1)
    .replace("security=reality", "security=none")
    .replace("#Demo", "#HWID");
  const denied = await trigger();
  assert.match(denied.updateError, /HWID/);
  assert.deepEqual(denied.list, next.list);
  body = endpoint(4);
  const recovered = await trigger();
  assert.equal(recovered.list[0].port, 4);
  assert.equal(recovered.updateError, "");
  const toggle = async () => {
    const result = await ui.evaluate(() =>
      chrome.runtime.sendMessage({ action: "toggle" }),
    );
    assert(result.ok, result.error);
  };
  await toggle();
  const active = await state();
  assert(active.localPort);
  body = endpoint(5) + "\n" + endpoint(4);
  const reordered = await trigger();
  assert(
    reordered.enabled &&
      reordered.selected === 1 &&
      reordered.localPort === active.localPort,
  );
  await toggle();
  assert(!(await state()).localPort);
  const options = await ctx.newPage();
  await options.goto(new URL("/options/options.html", worker.url()).href);
  await options.fill("#updateHours", "0");
  await options.click("form button");
  await options.waitForSelector("form output:not(:empty)");
  assert.equal(await alarm(), undefined);
  console.log(
    "Chrome: URL, auto-refresh ON/OFF, mixed formats, reordering, HTTP 502, HWID notice, recovery, disable OK",
  );
} finally {
  fixture.close();
  await ctx.close();
}
