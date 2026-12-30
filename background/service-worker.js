import api from "webextension-polyfill";
import { ff, read, save, seal, openSecret } from "../shared/storage.js";
import { validate } from "../shared/settings.js";
import {
  download,
  isURL,
  parseSubscription,
  subscriptionURL,
} from "./subscription.js";
import { nativeDownload, watchCore, verifyCore } from "./native.js";
import { authListener, privacy, route } from "./proxy-manager.js";
import { enqueue, refresh, step } from "./health-check.js";
import { fastest, blocked, config } from "./routes.js";
import { nextUpdate, mergeList, discardRetired, failure } from "./updates.js";
authListener();
if (!ff)
  chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
// Сериализуем команды и отдельные шаги, чтобы OFF мог прервать очередь между запросами.
let chain = Promise.resolve(),
  scheduled = false;
function run(fn) {
  const task = chain.then(fn);
  chain = task.catch(() => {});
  return task;
}
async function timers(s) {
  const due = nextUpdate(s);
  const existing = await api.alarms.get("subscription");
  if (due === null) {
    if (existing) await api.alarms.clear("subscription");
  } else if (
    !existing ||
    (Math.abs(existing.scheduledTime - due) > 1000 &&
      existing.scheduledTime > Date.now() + 1000)
  ) {
    await api.alarms.create("subscription", {
      when: Math.max(Date.now() + 500, due),
    });
  }
  const alarm = await api.alarms.get("periodic");
  if (alarm?.periodInMinutes !== s.settings.interval)
    await api.alarms.create("periodic", {
      periodInMinutes: s.settings.interval,
    });
  if (s.queue.length) {
    if (!(await api.alarms.get("resume")))
      await api.alarms.create("resume", { periodInMinutes: 1 });
  } else await api.alarms.clear("resume");
}
function pump() {
  if (scheduled) return;
  scheduled = true;
  setTimeout(
    () =>
      run(async () => {
        scheduled = false;
        const s = await read();
        if (!s.queue.length) return;
        try {
          await step(s);
        } catch (e) {
          s.queue = [];
          s.error = e.message;
          delete s.probe;
          await route(s).catch(() => {
            s.error = "Не удалось восстановить маршрут. Выключите прокси.";
          });
        }
        await save(s);
        if (s.queue.length) pump();
        else await timers(s);
      }),
    0,
  );
}
async function load(s, m) {
  if (s.enabled && !m.reload)
    throw Error("Выключите прокси перед заменой подписки.");
  if (m.reload && !s.source) throw Error("Нет сохранённой ссылки.");
  const sendId = m.reload ? !!s.sendId : m.sendId === true;
  const input = m.reload ? await openSecret(s.source) : m.input.trim();
  const format = m.reload ? s.sourceFormat || "url" : m.format;
  const remote =
    m.reload ||
    format === "url" ||
    format === "xray" ||
    (format === "auto" && isURL(input));
  let raw = input;
  if (remote) {
    if (format === "xray") {
      const url = subscriptionURL(input);
      if (!url.startsWith("https:")) throw Error("Для Xray URL нужен HTTPS.");
      const backup = m.reload
        ? s.list.find((p) => p.type === "vless" && p.health?.alive)
        : undefined;
      raw = await nativeDownload(url, sendId, backup);
    } else {
      try {
        raw = await download(input);
      } catch (e) {
        throw Error(e.message + " Для подписки VLESS попробуйте Xray URL.");
      }
    }
  }
  const { list, warning } = parseSubscription(raw, s.settings.limit, {
    xray: format === "xray",
  });
  if (!list.some((p) => !blocked(p, ff)))
    throw Error("Нет совместимых серверов для этого браузера.");
  await mergeList(s, list, m.reload, { seal, openSecret }, ff, blocked);
  s.sourceFormat = remote ? format : null;
  s.source = remote ? (m.reload ? s.source : await seal(input)) : null;
  s.sendId = remote && format === "xray" && sendId;
  s.updatedAt = remote ? Date.now() : null;
  s.retryAt = null;
  s.updateError = "";
  s.warning = warning;
  if (!s.enabled) s.ip = "";
  // В фоне при OFF никогда не устанавливаем временный браузерный прокси.
  if (m.background && !s.enabled) s.queue = [];
  else enqueue(s);
}
async function update() {
  const s = await read();
  const due = nextUpdate(s);
  if (due === null || due > Date.now() + 1000) {
    await timers(s);
    return;
  }
  try {
    await command({ action: "load", reload: true, background: true });
  } catch (e) {
    failure(s, e);
    await save(s);
    await timers(s);
  }
}
async function command(m) {
  const s = await read(),
    before = structuredClone(s);
  if (m.action === "favorite") {
    const p = s.list[m.index];
    if (
      !Number.isInteger(m.index) ||
      !p ||
      p.host !== m.host ||
      p.port !== m.port ||
      p.type !== m.type ||
      p.name !== m.name
    )
      throw Error("Список изменился. Выберите сервер ещё раз.");
    p.favorite = m.value === true;
    await save(s);
    return;
  }
  s.error = "";
  let apply = false,
    ip = false;
  switch (m.action) {
    case "version":
      return await verifyCore();
    case "load":
      await load(s, m);
      break;
    case "check":
      enqueue(s);
      break;
    case "stop":
      s.queue = [];
      break;
    case "ip":
      ip = true;
      break;
    case "settings":
      s.settings = validate(m.settings);
      s.retryAt = null;
      apply = true;
      ip = s.enabled;
      break;
    case "select":
      if (
        !s.list[m.index] ||
        !Number.isInteger(m.index) ||
        blocked(s.list[m.index], ff)
      )
        throw Error("Неподдерживаемый прокси.");
      s.auto = false;
      s.selected = m.index;
      apply = true;
      ip = s.enabled;
      break;
    case "auto": {
      s.auto = !s.auto;
      if (s.auto) {
        const i = fastest(s, ff);
        if (i >= 0) {
          s.selected = i;
          apply = true;
          ip = s.enabled;
        } else enqueue(s);
      }
      break;
    }
    case "toggle":
      s.enabled = !s.enabled;
      if (s.enabled && !s.list.length)
        throw Error("Сначала загрузите подписку.");
      if (!s.enabled) s.queue = [];
      apply = true;
      ip = true;
      break;
    case "periodic":
      if (!s.enabled || s.queue.length) return;
      enqueue(s);
      break;
    default:
      throw Error("Неизвестная команда.");
  }
  try {
    if (apply) {
      if (s.enabled) await privacy(s);
      await route(s);
      if (!s.enabled) await privacy(s);
    }
    discardRetired(s);
    await save(s);
    await timers(s);
  } catch (e) {
    if (apply) {
      await route(before);
      await privacy(before);
    }
    await save(before);
    throw e;
  }
  if (s.queue.length) pump();
  if (ip) {
    await refresh(s);
    await save(s);
  }
}
api.runtime.onMessage.addListener((m, sender) => {
  if (
    sender.id !== api.runtime.id ||
    !sender.url?.startsWith(api.runtime.getURL(""))
  )
    return;
  return run(() => command(m)).then(
    (version) => ({ ok: true, version }),
    (e) => ({ error: e.message }),
  );
});
api.alarms.onAlarm.addListener((a) => {
  if (a.name === "subscription") run(update);
  if (a.name === "periodic") run(() => command({ action: "periodic" }));
  if (a.name === "resume") pump();
});
async function restore() {
  const s = await read();
  delete s.probe;
  try {
    await route(s);
    await privacy(s);
    await timers(s);
  } catch (e) {
    s.error = e.message;
    s.queue = [];
    if (s.enabled && s.list[s.selected]?.type === "vless")
      await blockStalePort(s);
  }
  await save(s);
  if (s.queue.length) pump();
}
async function blockStalePort(s) {
  delete s.localPort;
  s.ip = "—";
  if (!ff) {
    const setting = await chrome.proxy.settings.get({ incognito: false });
    if (setting.levelOfControl === "controlled_by_this_extension") {
      await chrome.proxy.settings.set({ scope: "regular", value: config(s) });
    }
  }
}
api.runtime.onStartup.addListener(() => run(restore));
api.runtime.onInstalled.addListener(() => run(restore));
watchCore(() =>
  run(async () => {
    const s = await read();
    if (s.enabled && s.list[s.selected]?.type === "vless") {
      s.queue = [];
      s.error = "Ядро Xray остановлено. Переключите OFF и ON.";
      await blockStalePort(s);
      await save(s);
    }
  }),
);
run(restore);
