import test from "node:test";
import assert from "node:assert/strict";
import { mergeList } from "../background/updates.js";
import { blocked } from "../background/routes.js";
test("Избранные сверху, в каждой группе сначала быстрые", async () => {
  const list = [5, 120, null, 50, null].map((ms, i) => ({
    type: "http",
    host: "node" + i,
    port: 80,
    name: "test",
    favorite: [1, 2, 3].includes(i),
    health: { alive: ms !== null, latencyMs: ms },
  }));
  assert.deepEqual(serverOrder(list, false), [3, 1, 2, 0, 4]);
  for (const reload of [true, false]) {
    const s = { list, selected: 0 };
    const incoming = list
      .map(({ host, name, type, port }) => ({ host, name, type, port }))
      .reverse();
    await mergeList(s, incoming, reload, {}, false, blocked);
    assert.deepEqual(
      s.list.filter((p) => p.favorite).map((p) => p.host),
      ["node3", "node2", "node1"],
    );
  }
});
import { serverOrder } from "../popup/server-order.js";

test("Пинг, равные задержки, ожидающие проверки и недоступные узлы", () => {
  const alive = (latencyMs) => ({ health: { alive: true, latencyMs } });
  const list = [
    { health: { alive: false } },
    alive(500),
    {},
    alive(0),
    alive(50),
    alive(50),
    alive(null),
    { ...alive(10), type: "socks5", auth: "test" },
  ];
  const original = structuredClone(list);
  assert.deepEqual(serverOrder(list, false), [3, 4, 5, 1, 2, 6, 0, 7]);
  assert.deepEqual(serverOrder(list, true), [3, 7, 4, 5, 1, 2, 6, 0]);
  assert.deepEqual(list, original);
  list[1].health.latencyMs = 15;
  assert.deepEqual(serverOrder(list, false), [3, 1, 4, 5, 2, 6, 0, 7]);
});
