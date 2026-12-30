import api from "webextension-polyfill";
import { read, ff } from "../shared/storage.js";
import { blocked, matches } from "../background/routes.js";
import { ipHost } from "../background/ip-check.js";
import { nextUpdate } from "../background/updates.js";
import { serverOrder } from "./server-order.js";
import {
  createElement,
  Settings2,
  Activity,
  FileUp,
  RefreshCw,
  Zap,
  Info,
  ChevronDown,
  X,
  Check,
  LockKeyhole,
  Server,
  Star,
  ArrowRight,
} from "lucide";

const el = (id) => document.getElementById(id);
const icons = {
  settings: Settings2,
  activity: Activity,
  file: FileUp,
  refresh: RefreshCw,
  zap: Zap,
  info: Info,
  close: X,
};
function icon(node) {
  const svg = createElement(node);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("stroke-width", "1.5");
  return svg;
}
for (const b of document.querySelectorAll("[data-icon]"))
  b.prepend(icon(icons[b.dataset.icon]));
for (const box of document.querySelectorAll(".select"))
  box.append(icon(ChevronDown));
el("ip").append(icon(RefreshCw));
for (const id of ["info", "error"]) {
  el(id).append(icon(ArrowRight));
  el(id).onclick = () => {
    el("details").textContent = el(id).title;
  };
}
let state,
  busy = false,
  pasted = "";
function error(msg) {
  el("error").hidden = !msg;
  el("error").title = msg || "";
  el("error").querySelector("span").textContent = msg || "";
}
function span(cls, value) {
  const s = document.createElement("span");
  s.className = cls;
  s.textContent = value;
  return s;
}
function label(p) {
  // Чистим только отображаемую подпись. Исходное имя в профиле сохраняется.
  return String(p.name || "")
    .replace(
      /[\p{Extended_Pictographic}\p{Regional_Indicator}\uFE0F\u200D]/gu,
      "",
    )
    .replace(/\s+/g, " ")
    .trim();
}
function servers(s) {
  const list = el("list"),
    select = el("active");
  const focused = document.activeElement;
  const focus = focused.closest(".server, .favorite")?.dataset.index;
  const scroll = list.scrollTop;
  const changed = select.value !== "" && select.value !== String(s.selected);
  select.replaceChildren();
  list.replaceChildren();
  if (!s.list.length) {
    select.add(new Option("Нет выбранного сервера", ""));
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.append(
      icon(Server),
      span("", "Список серверов пуст"),
      span("sub", "Вставьте подписку или импортируйте JSON"),
    );
    list.append(empty);
  }
  const rows = document.createDocumentFragment();
  for (const i of serverOrder(s.list, ff)) {
    const p = s.list[i];
    const h = p.health,
      disabled = blocked(p, ff);
    const endpoint = p.host + ":" + p.port;
    const name = label(p);
    const protocol = p.type.toUpperCase();
    const title = (name ? name + " · " : "") + endpoint;
    const option = new Option((p.favorite ? "★ " : "") + title, String(i));
    option.disabled = disabled;
    select.add(option);
    const row = document.createElement("button");
    row.className = "server";
    row.dataset.index = i;
    row.disabled = disabled;
    row.setAttribute("aria-pressed", String(s.selected === i));
    const status = disabled
      ? "blocked"
      : !h
        ? "pending"
        : h.alive
          ? "alive"
          : "dead";
    const statusText = disabled
      ? "Не поддерживается"
      : !h
        ? "В очереди"
        : h.alive
          ? h.latencyMs + " мс"
          : "Недоступен";
    const titleLine = span("name", name || endpoint);
    const id = span("identity", "");
    id.append(titleLine);
    if (p.auth) id.append(icon(LockKeyhole));
    if (s.selected === i) id.append(icon(Check));
    const sub = span(
      "sub",
      [protocol, name ? endpoint : "", p.retired ? "Удалён из подписки" : ""]
        .filter(Boolean)
        .join(" · "),
    );
    const serverName = span("server-name", "");
    serverName.append(id, sub);
    const stat = span("stat " + status, "");
    const latency = span("latency", statusText);
    if (h?.alive && !disabled) {
      const signal = span("signal", "");
      const level =
        h.latencyMs <= 150
          ? 4
          : h.latencyMs <= 500
            ? 3
            : h.latencyMs <= 1000
              ? 2
              : 1;
      for (let n = 0; n < 4; n++)
        signal.append(span(n < level ? "lit" : "", ""));
      latency.append(signal);
    }
    stat.append(latency, span("sub", h?.alive ? h.exitIp : "—"));
    row.title = [
      protocol,
      title,
      p.auth ? "С авторизацией" : "",
      statusText,
      h?.exitIp,
    ]
      .filter(Boolean)
      .join(" · ");
    row.setAttribute("aria-label", row.title);
    row.append(span("dot " + status, ""), serverName, stat);
    row.onclick = () => send("select", { index: i });
    const star = document.createElement("button");
    star.className = "favorite";
    star.dataset.index = i;
    star.setAttribute("aria-pressed", String(!!p.favorite));
    star.title = p.favorite ? "Убрать из избранного" : "Добавить в избранное";
    star.setAttribute("aria-label", star.title + " · " + title);
    star.append(icon(Star));
    star.onclick = () =>
      send("favorite", {
        index: i,
        host: p.host,
        port: p.port,
        type: p.type,
        name: p.name,
        value: !p.favorite,
      });
    const item = document.createElement("div");
    item.className = "server-item";
    item.append(row, star);
    rows.append(item);
  }
  list.append(rows);
  select.value = s.list.length ? String(s.selected) : "";
  const selected = list.querySelector('.server[aria-pressed="true"]');
  select.title = selected?.title || "Активный сервер";
  list.scrollTop = scroll;
  if (focus !== undefined)
    list
      .querySelector(
        `.${focused.classList.contains("favorite") ? "favorite" : "server"}[data-index="${focus}"]`,
      )
      ?.focus({ preventScroll: true });
  if (changed) selected?.scrollIntoView({ block: "nearest" });
}
function render(s) {
  state = s;
  el("core").textContent = s.localPort
    ? "127.0.0.1:" + s.localPort
    : s.list.some((p) => p.type === "vless")
      ? "VLESS · REALITY"
      : "";
  error([s.updateError, s.error].filter(Boolean).join("\n"));
  el("status").textContent = s.enabled ? "Прокси включён" : "Прокси выключен";
  el("toggle").setAttribute("aria-checked", String(s.enabled));
  el("address").textContent = s.ip || "Проверить IP";
  el("ip").parentElement.classList.toggle("long", s.ip?.length > 21);
  el("ip").title =
    (s.ip ? s.ip + " · " : "") + "Обновить внешний IP через ipify";
  el("privacy").textContent =
    (s.protected ? "WebRTC ограничен" : "WebRTC без защиты") +
    " · " +
    { all: "Все сайты", allow: "Только список", bypass: "Исключения" }[
      s.settings.mode
    ];
  el("auto").setAttribute("aria-pressed", String(s.auto));
  servers(s);
  el("count").textContent = s.queue.length
    ? "Осталось проверить " + s.queue.length
    : "Доступно " +
      s.list.filter((p) => p.health?.alive).length +
      " из " +
      s.list.length;
  el("check").querySelector("span").textContent = s.queue.length
    ? "Остановить"
    : "Проверить все";
  const date = (t) =>
    new Date(t).toLocaleString("ru-RU", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  const due = nextUpdate(s);
  el("source").textContent = [
    s.updatedAt ? date(s.updatedAt) : "URL сохранён",
    due ? (s.retryAt ? "Повтор " : "Далее ") + date(due) : "Вручную",
    s.sendId ? "HWID" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  el("source").title = el("source").textContent;
  el("schedule").hidden = !s.source;
  el("reload").disabled = busy;
  const warnings = [
    s.warning,
    s.list[s.selected]?.retired &&
      "Сервер удалён из подписки. Он исчезнет при смене сервера или отключении.",
    s.enabled &&
      !matches(ipHost, s.settings) &&
      "Запрос к ipify идёт напрямую по правилам списка.",
    s.list.some((p) => blocked(p, ff)) &&
      "Авторизация этого типа SOCKS недоступна.",
    s.enabled && "Возможен локальный DNS. Обновите вкладки после смены защиты.",
  ].filter(Boolean);
  const notice =
    s.list.length && s.list.every((p) => p.type === "vless")
      ? "Проверка через ipify не меняет маршрут вкладок"
      : "Для VLESS выберите Xray URL или импортируйте JSON. В Chrome проверка HTTP/SOCKS при выключенном прокси временно обходит системный прокси.";
  el("info").title = [...warnings, notice].join("\n");
  el("notice").textContent = warnings[0]?.startsWith("Возможен локальный")
    ? "Возможен локальный DNS. Обновите вкладки"
    : warnings[0] || notice;
  el("info").classList.toggle("warn", !!warnings.length);
  for (const id of ["check", "auto", "active", "toggle"])
    el(id).disabled = !s.list.length;
  el("load").disabled = s.enabled || busy;
  el("load").title = s.enabled
    ? "Для замены подписки выключите прокси"
    : "Загрузить подписку";
}

async function send(action, data = {}) {
  if (busy || !state) return;
  busy = true;
  el("load").disabled = el("reload").disabled = true;
  if (action === "load") el("load").textContent = "Загрузка…";
  try {
    const r = await api.runtime.sendMessage({ action, ...data });
    if (r.error) throw Error(r.error);
    if (action === "load") {
      el("input").value = pasted = "";
      el("hwid").checked = false;
    }
    render(await read());
  } catch (e) {
    error(e.message);
  } finally {
    busy = false;
    el("load").disabled = state.enabled;
    el("reload").disabled = false;
    el("load").textContent = "Загрузить";
  }
}
// В поле пароля браузер убирает переводы строк. Держим многострочную вставку только до загрузки.
el("input").onpaste = (e) => {
  const text = e.clipboardData.getData("text/plain").trim();
  if (!/[\r\n]/.test(text)) return;
  e.preventDefault();
  pasted = text;
  el("input").value = "••••••••";
};
el("input").oninput = () => {
  pasted = "";
};
el("load").onclick = () =>
  send("load", {
    input: pasted || el("input").value,
    format: el("format").value,
    sendId: el("format").value === "xray" && el("hwid").checked,
    reload: !!state.source && !el("input").value.trim(),
  });
el("input").onkeydown = (e) => {
  if (e.key === "Enter") el("load").click();
};
el("format").onchange = () => {
  el("device").hidden = el("format").value !== "xray";
  el("hwid").checked = false;
  el("input").placeholder = {
    auto: "Ссылка или текст",
    url: "Ссылка на подписку",
    xray: "Ссылка Xray",
    text: "Список прокси или JSON",
  }[el("format").value];
};
el("reload").onclick = () => send("load", { reload: true });
el("active").onchange = () =>
  send("select", { index: Number(el("active").value) });
el("check").onclick = () => send(state.queue.length ? "stop" : "check");
for (const id of ["toggle", "auto", "ip"]) el(id).onclick = () => send(id);
for (const id of ["options", "file"])
  el(id).onclick = () => api.runtime.openOptionsPage();
el("native").onclick = async () => {
  const r = await api.runtime.sendMessage({ action: "version" });
  if (r.error) error(r.error);
  else {
    error("");
    el("core").textContent = "Xray " + r.version + " доступен";
  }
};
api.storage.onChanged.addListener((c) => {
  if (c.state) render(c.state.newValue);
});
read().then(render);
