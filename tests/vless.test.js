import test from "node:test";
import assert from "node:assert/strict";
import { parseList } from "../background/subscription.js";
import { config } from "../background/routes.js";
import { defaults } from "../shared/settings.js";
const publicKey = "x".repeat(43),
  id = "11111111-2222-4333-8444-555555555555";
const link =
  "vless://" +
  id +
  "@remote.example:443?security=reality&type=tcp&fp=firefox&flow=xtls-rprx-vision&pbk=" +
  publicKey +
  "&sid=1111&sni=site.example#One";
const profile = parseList(link)[0].profile;
const { host, port, flow, serverName, fingerprint, shortId } = profile;
const item = {
  tag: "One",
  protocol: "vless",
  settings: { vnext: [{ address: host, port, users: [{ id, flow }] }] },
  streamSettings: {
    security: "reality",
    network: "tcp",
    realitySettings: { serverName, fingerprint, publicKey, shortId },
  },
};
test("Base64 VLESS, старый и новый формат Xray дают одинаковые параметры", () => {
  const flat = { ...item, settings: { address: host, port, id, flow } };
  const raw = JSON.stringify([
    {
      outbounds: [item, { protocol: "freedom" }, flat],
      inbounds: [{ listen: "0.0.0.0" }],
      log: { access: "bad.log" },
    },
  ]);
  const entries = parseList(raw);
  assert.equal(entries.length, 2);
  assert.deepEqual(entries[0], parseList(btoa(link))[0]);
  assert.deepEqual(entries[1], entries[0]);
  assert(!JSON.stringify(entries).includes("bad.log"));
  assert.throws(() => parseList(raw, 1));
});
test("Поддерживается fragment из конфигурации REALITY", () => {
  const o = structuredClone(item);
  o.streamSettings.finalmask = {
    tcp: [
      {
        type: "fragment",
        settings: { length: "10-20", interval: "10-20", packets: "tlshello" },
      },
    ],
  };
  assert.equal(
    parseList(JSON.stringify({ outbounds: [o] }))[0].profile.fragment,
    true,
  );
});
test("Ошибки VLESS и HTML не раскрывают ключи", () => {
  for (const s of [
    link.replace("tcp", "ws"),
    link.replace("1111&sni", "aaa&sni"),
    link.replace(publicKey, "bad"),
    "<html>" + link,
  ]) {
    assert.throws(
      () => parseList(s),
      (e) => !e.message.includes(id) && !e.message.includes(publicKey),
    );
  }
});
test("В PAC доступен только локальный порт, включая split и пробу обычного прокси", () => {
  const s = {
    enabled: true,
    settings: { ...defaults, mode: "allow", domains: ["example.org"] },
    selected: 0,
    list: parseList(link),
    localPort: 52433,
  };
  const pac = config(s, { type: "http", host: "probe.example", port: 3128 })
    .pacScript.data;
  assert(
    pac.includes("PROXY 127.0.0.1:52433") &&
      pac.includes("PROXY probe.example:3128") &&
      pac.includes("example.org"),
  );
  assert(!pac.includes(id) && !pac.includes(host));
  delete s.localPort;
  assert(config(s).pacScript.data.includes('PROXY 127.0.0.1:1"'));
});
