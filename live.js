// Запуск по явному запросу с путём к локальному файлу подписки.
// Временный профиль загружает только первый сервер и обращается к ipify.
import { chromium } from "playwright";
import path from "node:path";
import fs from "node:fs";
import { parseList } from "./background/subscription.js";
import assert from "node:assert/strict";
const server = parseList(fs.readFileSync(process.argv[2], "utf8"), 500).find(
  (x) => x.type === "vless",
);
if (!server) throw Error("Нужен файл с VLESS REALITY.");
const p = server.profile;
const input = JSON.stringify({
  outbounds: [
    {
      protocol: "vless",
      settings: { address: p.host, port: p.port, id: p.id, flow: p.flow },
      streamSettings: {
        network: "tcp",
        security: "reality",
        realitySettings: {
          serverName: p.serverName,
          fingerprint: p.fingerprint,
          publicKey: p.publicKey,
          shortId: p.shortId,
        },
        finalmask: p.fragment
          ? {
              tcp: [
                {
                  type: "fragment",
                  settings: {
                    packets: "tlshello",
                    interval: "10-20",
                    length: "10-20",
                  },
                },
              ],
            }
          : undefined,
      },
    },
  ],
});
const ext = path.resolve("dist/chrome");
const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext],
});
try {
  const worker =
    ctx.serviceWorkers()[0] ||
    (await ctx.waitForEvent("serviceworker", { timeout: 10000 }));
  const ui = await ctx.newPage();
  await ui.goto(new URL("/popup/popup.html", worker.url()).href);
  await ui.waitForSelector("#count:not(:empty)");
  const command = async (m) => {
    const r = await ui.evaluate((x) => chrome.runtime.sendMessage(x), m);
    if (r.error) throw Error(r.error);
  };
  await command({ action: "load", format: "text", input });
  await ui.getByText("Доступно 1 из 1").waitFor({ timeout: 22000 });
  await command({ action: "toggle" });
  const status = () =>
    ui.evaluate(async () => {
      const { state: s } = await chrome.storage.local.get("state");
      return {
        enabled: s.enabled,
        verified: s.ip === s.list[0].health.exitIp,
        port: s.localPort,
        ip: s.ip,
      };
    });
  const current = await status();
  assert(
    current.enabled && current.port && current.verified,
    "Не совпадает IP проверки и расширения",
  );
  const page = await ctx.newPage();
  const response = await page.goto("https://api.ipify.org?format=json", {
    timeout: 12000,
  });
  const { ip } = await response.json();
  assert(ip === current.ip, "IP вкладки отличается от IP выхода");
  await command({ action: "toggle" });
  const off = await status();
  assert(!off.enabled && !off.port);
  console.log(
    "Native, extension and tab IP match. OFF restored. Different exit from OFF:",
    off.ip !== "—" && ip !== off.ip,
  );
} finally {
  await ctx.close();
}
