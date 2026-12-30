import { parse } from "yaml";
import { fromConfig, fromLink } from "./vless.js";
const max = 5 * 1024 * 1024;
function entry(o) {
  const type = String(o.type || "http").toLowerCase(),
    host = String(o.host ?? o.server ?? "").toLowerCase();
  if (
    !["http", "https", "socks4", "socks5"].includes(type) ||
    !/^([a-z0-9_-]+\.)*[a-z0-9_-]+$|^\[[a-f0-9:]+\]$/i.test(host) ||
    host.length > 253 ||
    !/^\d{1,5}$/.test(String(o.port)) ||
    +o.port < 1 ||
    +o.port > 65535
  )
    throw Error();
  const p = {
    type,
    host: new URL("http://" + host).hostname,
    port: +o.port,
    name: String(o.name ?? "").slice(0, 80),
  };
  if (o.username != null || o.password != null) {
    if (!String(o.username ?? "")) throw Error();
    p.credentials = {
      username: String(o.username),
      password: String(o.password ?? ""),
    };
  }
  return p;
}
function line(s) {
  if (/^vless:\/\//i.test(s)) return fromLink(s);
  const m = s.match(
    /^(?:(https?|socks[45]):\/\/)?(?:([^:@/]+)(?::([^@/]*))?@)?(\[[\da-f:]+\]|[^:/@\s]+):(\d+)(?::([^:]+):(.*)|\/?)$/i,
  );
  if (!m || (m[2] && m[6])) throw Error();
  return entry({
    type: m[1],
    host: m[4],
    port: m[5],
    username: m[2] ? decodeURIComponent(m[2]) : m[6],
    password: m[2] ? decodeURIComponent(m[3] || "") : m[7],
  });
}
export function subscriptionURL(input) {
  let u;
  try {
    u = new URL(input);
  } catch {
    throw Error("Некорректный адрес подписки.");
  }
  if (
    !["http:", "https:"].includes(u.protocol) ||
    u.username ||
    u.password ||
    /\s/.test(input)
  )
    throw Error("Нужен URL HTTP(S) без учётных данных.");
  return u.href;
}
export function isURL(s) {
  return (
    /^https?:\/\//i.test(s) &&
    !/\s/.test(s) &&
    !/^https?:\/\/[^/]+:\d+\/?$/i.test(s)
  );
}
export async function download(input) {
  const url = subscriptionURL(input);
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
    });
    if (!res.ok) throw Error("Подписка вернула HTTP " + res.status);
    const reader = res.body.getReader(),
      decoder = new TextDecoder();
    let size = 0,
      raw = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) return raw + decoder.decode();
      size += value.length;
      if (size > max) {
        controller.abort();
        throw Error("Подписка превышает 5 МБ.");
      }
      raw += decoder.decode(value, { stream: true });
    }
  } catch (e) {
    if (e.message.startsWith("Подписка")) throw e;
    throw Error(
      controller.signal.aborted
        ? "Таймаут подписки (15 с)."
        : "Ошибка сети. Проверьте URL, перенаправления и доступ к сайту.",
    );
  } finally {
    clearTimeout(timer);
  }
}

export function parseSubscription(raw, limit = 100, { xray = false } = {}) {
  if (new TextEncoder().encode(raw).length > max)
    throw Error("Подписка превышает 5 МБ.");
  let s = raw.trim();
  const list = [],
    reasons = new Map();
  function skip(e) {
    const reason = e?.message?.startsWith("VLESS:")
      ? e.message
      : "Другой формат или служебная строка.";
    reasons.set(reason, (reasons.get(reason) || 0) + 1);
  }
  function append(p) {
    if (xray && p.type !== "vless") {
      skip();
      return;
    }
    if (list.length >= limit)
      throw new RangeError(
        "Лимит прокси " + limit + ". Измените его в настройках.",
      );
    list.push(p);
  }
  function parseRow(row) {
    try {
      if (row?.outbounds) {
        if (!Array.isArray(row.outbounds)) throw Error();
        for (const o of row.outbounds) {
          if (o?.protocol !== "vless") continue;
          try {
            for (const p of fromConfig({
              remarks: row.remarks,
              outbounds: [o],
            }))
              append(p);
          } catch (e) {
            if (e instanceof RangeError) throw e;
            skip(e);
          }
        }
      } else append(typeof row === "string" ? line(row) : entry(row));
    } catch (e) {
      if (e instanceof RangeError) throw e;
      skip(e);
    }
  }
  try {
    // Подписка может быть списком URI или JSON под одной обёрткой Base64.
    if (s && /^[a-z0-9+/=_\s-]+$/i.test(s)) {
      const b = atob(s.replaceAll("-", "+").replaceAll("_", "/"));
      s = new TextDecoder()
        .decode(Uint8Array.from(b, (c) => c.charCodeAt(0)))
        .trim();
    }
    if (s.startsWith("<"))
      throw Error(
        "Получена HTML-страница вместо подписки. Нужна ссылка для клиента.",
      );
    // Провайдер может вернуть HTTP 200 и служебные узлы вместо подписки.
    const notices = [];
    function notice(value) {
      let name = String(value ?? "");
      name = new URLSearchParams("name=" + name.replaceAll("&", "%26")).get(
        "name",
      );
      notices.push(name.slice(0, 250));
    }
    if (
      s.startsWith("{") ||
      (s.startsWith("[") && !/^\[[a-f\d:]+\]:/i.test(s))
    ) {
      const doc = JSON.parse(s);
      for (const row of Array.isArray(doc) ? doc : [doc]) {
        notice(row?.remarks);
        parseRow(row);
      }
    } else if (/^proxies\s*:/m.test(s)) {
      const rows = parse(s, { maxAliasCount: 0, logLevel: "silent" }).proxies;
      if (!Array.isArray(rows)) throw Error();
      for (const row of rows) parseRow(row);
    } else {
      for (const text of s.split(/\r?\n/)) {
        const row = text.trim();
        if (row && !row.startsWith("#")) {
          if (row.includes("#")) notice(row.slice(row.indexOf("#") + 1));
          parseRow(row);
        }
      }
    }
    if (!list.length) {
      const text = notices.join(" ");
      if (/лимит устройств|device limit|max devices/i.test(text))
        throw Error("Достигнут лимит устройств у провайдера.");
      if (/\bhwid\b/i.test(text))
        throw Error(
          "Провайдер требует HWID. Без ID устройства серверы не выдаются.",
        );
    }
  } catch (e) {
    if (
      (e instanceof RangeError && e.message.startsWith("Лимит")) ||
      /^(Получена HTML|Достигнут лимит|Провайдер требует)/.test(e.message)
    )
      throw e;
    throw Error("Не удалось разобрать JSON, YAML или Base64 подписки.");
  }
  const skipped = [...reasons.values()].reduce((a, b) => a + b, 0);
  const warning = [...reasons]
    .map(([reason, n]) => n + " × " + reason)
    .join(" ");
  if (!list.length)
    throw Error(
      (xray
        ? "В ответе нет совместимых VLESS TCP/REALITY. "
        : "Нет совместимых серверов. ") + warning,
    );
  return { list, skipped, warning };
}
export function parseList(raw, limit = 100) {
  return parseSubscription(raw, limit).list;
}
