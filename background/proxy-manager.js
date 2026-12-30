import api from "webextension-polyfill";
import { ff, read, openSecret } from "../shared/storage.js";
import { matches, config, blocked } from "./routes.js";
import { ipHost } from "./ip-check.js";
import { startCore, stopCore } from "./native.js";
export async function route(s, probe) {
  if (s.enabled && blocked(s.list[s.selected], ff))
    throw Error("SOCKS с авторизацией не поддерживается этим браузером.");
  const active = s.enabled && s.list[s.selected];
  if (active?.type === "vless") {
    s.localPort = await startCore(active);
  } else {
    delete s.localPort;
  }
  await browserRoute(s, probe);
  if (!s.localPort) stopCore();
}
async function browserRoute(s, probe) {
  if (ff) return;
  const settings = chrome.proxy.settings;
  const current = await settings.get({ incognito: false });
  const ours = current.levelOfControl === "controlled_by_this_extension";
  const value = config(s, probe);
  if (!value) {
    if (ours) await settings.clear({ scope: "regular" });
    return;
  }
  if (
    !ours &&
    (current.levelOfControl !== "controllable_by_this_extension" ||
      !["system", "direct"].includes(current.value.mode))
  )
    throw Error("Прокси управляется политикой или другой конфигурацией.");
  await settings.set({ scope: "regular", value });
  if (
    (await settings.get({ incognito: false })).levelOfControl !==
    "controlled_by_this_extension"
  )
    throw Error("Браузер не применил прокси.");
}
export async function privacy(s) {
  const protect = s.enabled && s.settings.rtc;
  const setting = ff
    ? api.privacy.network.peerConnectionEnabled
    : api.privacy.network.webRTCIPHandlingPolicy;
  const id = "disable-rtc";
  const registered = (
    await api.scripting.getRegisteredContentScripts({ ids: [id] })
  ).length;
  if (protect) {
    await setting.set({ value: ff ? false : "disable_non_proxied_udp" });
    if (
      (await setting.get({})).value !== (ff ? false : "disable_non_proxied_udp")
    )
      throw Error("Браузер запрещает защиту WebRTC.");
    if (!registered)
      await api.scripting.registerContentScripts([
        {
          id,
          matches: ["<all_urls>"],
          js: ["background/webrtc.js"],
          world: "MAIN",
          allFrames: true,
          runAt: "document_start",
        },
      ]);
  } else {
    if (registered) await api.scripting.unregisterContentScripts({ ids: [id] });
    if (
      (await setting.get({})).levelOfControl === "controlled_by_this_extension"
    )
      await setting.clear({});
  }
  s.protected = protect;
}
function target(s, url) {
  if (s.probe != null && new URL(url).hostname === ipHost)
    return s.list[s.probe];
  if (s.enabled && matches(new URL(url).hostname, s.settings))
    return s.list[s.selected];
}
export function firefoxListener() {
  api.proxy.onRequest.addListener(
    async (d) => {
      if (d.incognito) return [];
      const s = await read();
      const p = target(s, d.url);
      if (!p) return s.enabled ? { type: "direct" } : [];
      if (p.type === "vless")
        return [
          { type: "http", host: "127.0.0.1", port: s.localPort || 1 },
          null,
        ];
      const socks = p.type === "socks5";
      return [
        {
          type: socks ? "socks" : p.type,
          host: p.host,
          port: p.port,
          ...(socks
            ? { proxyDNS: true, ...(p.auth ? await openSecret(p.auth) : {}) }
            : {}),
        },
        null,
      ];
    },
    { urls: ["<all_urls>"] },
  );
}
export function authListener() {
  const attempted = new Set();
  async function auth(d) {
    if (!d.isProxy || d.incognito) return {};
    const s = await read(),
      p = target(s, d.url);
    if (
      !p ||
      p.type === "vless" ||
      !d.challenger ||
      d.challenger.host.toLowerCase() !== p.host ||
      d.challenger.port !== p.port ||
      p.type.startsWith("socks")
    )
      return {};
    if (!p.auth || attempted.has(d.requestId)) return { cancel: true };
    attempted.add(d.requestId);
    return { authCredentials: await openSecret(p.auth) };
  }
  const filter = { urls: ["<all_urls>"] };
  // Никогда не отвечаем на 401 от сайта. Повторный 407 отменяем.
  if (ff)
    api.webRequest.onAuthRequired.addListener(
      (d) => auth(d).catch(() => ({ cancel: true })),
      filter,
      ["blocking"],
    );
  else
    chrome.webRequest.onAuthRequired.addListener(
      (d, done) => {
        auth(d).then(done, () => done({ cancel: true }));
      },
      filter,
      ["asyncBlocking"],
    );
  for (const event of [
    api.webRequest.onCompleted,
    api.webRequest.onErrorOccurred,
  ])
    event.addListener((d) => attempted.delete(d.requestId), filter);
}
