import api from "webextension-polyfill";
import { save, ff } from "../shared/storage.js";
import { route } from "./proxy-manager.js";
import { fastest, blocked } from "./routes.js";
import { checkIP } from "./ip-check.js";
import { probeCore } from "./native.js";
import { discardRetired } from "./updates.js";
export function enqueue(s) {
  s.queue = s.list.map((_, i) => i).filter((i) => !blocked(s.list[i], ff));
  s.error = s.queue.length ? "" : "Нет совместимых прокси для проверки.";
}
export async function refresh(s) {
  try {
    s.ip = await checkIP();
  } catch {
    s.ip = "—";
    s.error = "ipify недоступен. Проверьте маршрут и авторизацию.";
  }
}
export async function step(s) {
  const index = s.queue[0],
    p = s.list[index];
  // Для VLESS временное ядро проверяет IP, не затрагивая маршрут браузера.
  if (p.type === "vless") {
    p.health = await probeCore(p);
  } else {
    // Индекс остаётся в очереди до восстановления маршрута. При выгрузке повторяем шаг.
    s.probe = index;
    await save(s);
    try {
      await route(s, p);
      const start = performance.now();
      try {
        const exitIp = await checkIP();
        p.health = {
          alive: true,
          latencyMs: Math.round(performance.now() - start),
          exitIp,
          checkedAt: Date.now(),
        };
      } catch {
        p.health = {
          alive: false,
          latencyMs: null,
          exitIp: "",
          checkedAt: Date.now(),
        };
      }
    } finally {
      delete s.probe;
      await route(s);
      await save(s);
    }
  }
  s.queue.shift();
  if (s.queue.length) return;
  const best = fastest(s, ff),
    old = s.selected,
    dead = s.list[old].health?.alive === false;
  if (
    best >= 0 &&
    ((s.auto && (!dead || !s.enabled)) ||
      (dead && s.enabled && s.settings.fallback === "switch"))
  )
    s.selected = best;
  if (s.enabled && old !== s.selected) {
    try {
      await route(s);
      await save(s);
    } catch (e) {
      s.selected = old;
      await route(s);
      throw e;
    }
  }
  if (best < 0)
    s.error = "Нет доступных прокси. Проверьте соединение и доступность ipify.";
  if (s.enabled && dead) {
    const message =
      old === s.selected
        ? "Активный прокси недоступен. Маршрут сохранён."
        : "Резервный прокси — " + s.list[s.selected].host;
    s.error = message;
    await api.notifications
      .create({
        type: "basic",
        iconUrl: api.runtime.getURL("icons/icon48.png"),
        title: "ProxyFromSubscription",
        message,
      })
      .catch(() => {});
  }
  if (s.enabled) await refresh(s);
  discardRetired(s);
}
