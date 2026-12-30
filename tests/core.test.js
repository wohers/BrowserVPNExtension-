import test from "node:test";
import assert from "node:assert/strict";
import {
  parseList,
  subscriptionURL,
  isURL,
} from "../background/subscription.js";
import { config, fastest, matches } from "../background/routes.js";
import { validate, defaults } from "../shared/settings.js";
test("flat and base64", () => {
  const s =
    "foo:81\nfoo:82:u:p\nhttp://u:p%40ss@foo:80\nsocks5://u:p@foo:1080\nsocks4://foo:1080\nhttps://foo:443";
  assert.deepEqual(parseList(s), parseList(btoa(s)));
  assert.equal(parseList(s)[2].credentials.password, "p@ss");
  assert.equal(parseList(s)[5].port, 443);
  assert.throws(() => parseList(btoa(btoa(s))));
  assert.throws(() => parseList(s, 2));
});
test("JSON and Clash", () => {
  assert.deepEqual(
    parseList('[{"host":"a","port":80,"type":"http"}]'),
    parseList("proxies:\n  - {server: a, type: http, port: 80}"),
  );
  assert.equal(
    parseList(
      "proxies:\n  - name: Тест\n    server: abc\n    port: 42\n    type: socks5",
    )[0].name,
    "Тест",
  );
});
test("validation", () => {
  for (const s of ["file:///a", "ftp://a", "https://u:p@host"])
    assert.throws(() => subscriptionURL(s));
  for (const s of ["a:0", "a:65536", 'x";:80', "vless://u@a:80", ""])
    assert.throws(() => parseList(s));
  assert.throws(() => validate({ ...defaults, domains: ['a";bad'] }));
  assert(!isURL("http://x:80"));
  assert(isURL("https://x:80/list"));
});
test("routing and probe", () => {
  const settings = { ...defaults, mode: "allow", domains: ["*.example.org"] };
  assert(matches("a.example.org", settings));
  assert(!matches("example.org", settings));
  const list = parseList("foo:3128\nsocks5://bar:1080");
  const s = { enabled: true, selected: 0, settings, list };
  const pac = config(s, list[1]).pacScript.data;
  assert(pac.includes("SOCKS5 bar:1080") && pac.includes("PROXY foo:3128"));
  settings.mode = "bypass";
  assert(!matches("a.example.org", settings));
  s.enabled = false;
  assert.equal(config(s), null);
});
test("fastest compatible", () => {
  const list = [30, 2, 15, 1].map((latencyMs, i) => ({
    type: i === 1 ? "socks5" : "http",
    auth: "cipher",
    health: { alive: i !== 3, latencyMs },
  }));
  assert.equal(fastest({ list }, false), 2);
  assert.equal(fastest({ list }, true), 1);
});
