import { chromium } from "playwright";
import http from "node:http";
import https from "node:https";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pfs-"));
const ssl =
  process.env.OPENSSL ||
  (process.platform === "win32"
    ? "C:/Program Files/Git/usr/bin/openssl.exe"
    : "openssl");
execFileSync(
  ssl,
  [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    "key.pem",
    "-out",
    "cert.pem",
    "-days",
    "1",
    "-subj",
    "/CN=api.ipify.org",
  ],
  { cwd: tmp, stdio: "ignore" },
);
const tls = https.createServer(
  {
    key: fs.readFileSync(path.join(tmp, "key.pem")),
    cert: fs.readFileSync(path.join(tmp, "cert.pem")),
  },
  (_, r) => {
    r.setHeader("Connection", "close");
    r.end('{"ip":"192.0.2.15"}');
  },
);
fs.unlinkSync(path.join(tmp, "key.pem"));
fs.unlinkSync(path.join(tmp, "cert.pem"));
fs.rmdirSync(tmp);
let accepted = 0;
const server = http.createServer();
server.on("connect", (req, socket) => {
  socket.on("error", () => {});
  if (req.url !== "api.ipify.org:443") return socket.destroy();
  if (
    req.headers["proxy-authorization"] !==
    "Basic " + Buffer.from("demo:only-test").toString("base64")
  )
    return socket.end(
      'HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="local"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n',
    );
  accepted++;
  socket.write("HTTP/1.1 200 OK\r\n\r\n");
  tls.emit("connection", socket);
});
const ext = path.resolve("dist/chrome");
const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  args: [
    "--disable-extensions-except=" + ext,
    "--load-extension=" + ext,
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    "--ignore-certificate-errors",
  ],
});
try {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const worker =
    ctx.serviceWorkers()[0] ||
    (await ctx.waitForEvent("serviceworker", { timeout: 7000 }));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.error(e.message));
  await page.goto(new URL("/popup/popup.html", worker.url()).href);
  await page.waitForSelector("#count:not(:empty)");
  await page.locator("#input").evaluate(
    (input, text) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", text);
      input.dispatchEvent(new ClipboardEvent("paste", { clipboardData }));
    },
    "http://demo:only-test@127.0.0.1:" +
      server.address().port +
      "\n127.0.0.1:1",
  );
  await page.click("#load");
  const state = () =>
    page.evaluate(async () => (await chrome.storage.local.get("state")).state);
  await page.getByText("Доступно 1 из 2").waitFor({ timeout: 20000 });
  const result = await state();
  console.log(
    result.list.map((x) => x.health),
    result.error,
    accepted,
  );
  assert.equal(result.list[0].health.exitIp, "192.0.2.15");
  assert.equal(result.list[1].health.alive, false);
  assert(!JSON.stringify(result).includes("only-test"));
  const command = async (data) => {
    const r = await page.evaluate((m) => chrome.runtime.sendMessage(m), data);
    assert.equal(r.error, undefined);
  };
  const mode = () =>
    page.evaluate(async () => (await chrome.proxy.settings.get({})).value.mode);
  await command({ action: "toggle" });
  assert.equal(await mode(), "fixed_servers");
  assert.equal((await state()).ip, "192.0.2.15");
  assert((await state()).protected);
  await command({
    action: "settings",
    settings: { ...result.settings, mode: "allow", domains: ["api.ipify.org"] },
  });
  assert.equal(await mode(), "pac_script");
  assert.equal((await state()).ip, "192.0.2.15");
  await command({ action: "select", index: 1 });
  await command({ action: "check" });
  await page.getByText(/Резервный прокси/).waitFor({ timeout: 20000 });
  assert.equal((await state()).selected, 0);
  await command({
    action: "settings",
    settings: { ...result.settings, mode: "allow", domains: ["other.test"] },
  });
  assert.equal((await state()).ip, "—");
  await command({ action: "toggle" });
  assert(!(await state()).protected);
  assert(["system", "direct"].includes(await mode()));
  if (process.argv.includes("--native")) {
    console.log("Chrome ID", new URL(worker.url()).host);
    const r = await page.evaluate(() =>
      chrome.runtime.sendMessage({ action: "version" }),
    );
    assert.equal(r.error, undefined);
    console.log("Xray", r.version);
    const id = crypto.randomUUID();
    const input =
      "vless://" +
      id +
      "@127.0.0.1:1?security=reality&type=tcp&flow=xtls-rprx-vision&pbk=" +
      "x".repeat(43) +
      "&sni=example.org&fp=firefox#Local";
    await command({ action: "load", format: "text", input });
    await page.getByText("Доступно 0 из 1").waitFor({ timeout: 20000 });
    await command({ action: "settings", settings: result.settings });
    await command({ action: "toggle" });
    const active = await state();
    assert(active.localPort > 1024);
    assert(!JSON.stringify(active).includes(id));
    const pac = await page.evaluate(
      async () => (await chrome.proxy.settings.get({})).value.pacScript.data,
    );
    assert(pac.includes("PROXY 127.0.0.1:" + active.localPort));
    assert.equal(active.ip, "—");
    await command({ action: "toggle" });
    assert(!(await state()).localPort);
    assert(["system", "direct"].includes(await mode()));
    console.log("Native Messaging OK");
  }
  console.log("Chromium OK");
} finally {
  server.close();
  await ctx.close();
}
