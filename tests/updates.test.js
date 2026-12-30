import test from "node:test";
import assert from "node:assert/strict";
import { parseSubscription } from "../background/subscription.js";
import { blocked, fastest } from "../background/routes.js";
import {
  mergeList,
  discardRetired,
  nextUpdate,
  failure,
} from "../background/updates.js";
const link =
  "vless://00000000000000000000000000000000@one.example:443?security=REALITY&network=raw&serverName=site.example&publicKey=" +
  "x".repeat(43) +
  "&shortId=aa&fp=chrome#90%";
test("Совместимые узлы из смешанного ответа остаются доступны", () => {
  const r = parseSubscription(
    [link, link.replace("raw", "ws"), "ss://bad", "a:80"].join("\n"),
    20,
    { xray: true },
  );
  assert.equal(r.list.length, 1);
  assert.equal(r.skipped, 3);
  assert.equal(r.list[0].name, "90%");
  assert.equal(r.list[0].profile.id.length, 36);
});
test("Служебные сообщения HWID в URI и JSON не заменяют список", () => {
  const note = "Включите передачу HWID";
  const rejected =
    link.replace("REALITY", "none") + " " + encodeURIComponent(note);
  for (const body of [
    btoa(rejected),
    JSON.stringify([{ remarks: note, outbounds: [] }]),
  ]) {
    assert.throws(() => parseSubscription(body), /HWID/);
  }
});
test("При удалении текущего узла не обрываем активное соединение", async () => {
  const old = {
    type: "http",
    host: "a",
    port: 80,
    health: { alive: true, latencyMs: 10 },
  };
  const s = { enabled: true, selected: 0, list: [old], queue: [] };
  const list = [
    {
      type: "http",
      host: "b",
      port: 80,
      health: { alive: true, latencyMs: 100 },
    },
  ];
  await mergeList(s, list, true, {}, false, blocked);
  assert(s.list[s.selected].retired);
  assert.equal(fastest(s, false), 0);
  s.enabled = false;
  discardRetired(s);
  assert.equal(s.list.length, 1);
  assert.equal(s.selected, 0);
});
test("Расписание и повтор после ошибки", () => {
  const s = { source: "encrypted", settings: {}, updatedAt: 10 };
  assert.equal(nextUpdate(s), 21600010);
  failure(s, Error("HTTP 502"), 123);
  assert.equal(nextUpdate(s), 900123);
  failure(s, Error("HWID"), 123);
  assert.equal(nextUpdate(s), 21600123);
  s.settings.updateHours = 0;
  assert.equal(nextUpdate(s), null);
});
