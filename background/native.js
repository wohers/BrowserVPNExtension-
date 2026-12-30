import api from "webextension-polyfill";
import { openSecret } from "../shared/storage.js";
const host = "org.proxyfromsubscription.xray";
const unavailable =
  "Нет связи с Xray. Запустите native/install.ps1 для ID " +
  api.runtime.id +
  " и перезагрузите расширение.";
let active,
  onLoss = () => {};
export function watchCore(callback) {
  onLoss = callback;
}
function request(message, keep = false) {
  return new Promise((resolve, reject) => {
    let port;
    try {
      port = api.runtime.connectNative(host);
    } catch {
      reject(Error(unavailable));
      return;
    }
    let chunks = "",
      done = false;
    const timeout = setTimeout(
      () => finish("Истёк таймаут локального компонента Xray."),
      20000,
    );
    function finish(error, result) {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      if (!keep || error) port.disconnect();
      if (error) reject(Error(error));
      else resolve({ ...result, channel: port, body: chunks });
    }
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (active?.channel === port) {
        active = null;
        onLoss();
      }
      finish(unavailable);
    });
    port.onMessage.addListener((r) => {
      if (typeof r.chunk === "string") {
        chunks += r.chunk;
        if (chunks.length > 5242880) finish("Подписка превышает 5 МБ.");
      } else finish(r.error, r);
    });
    port.postMessage(message);
  });
}
export async function nativeDownload(url, sendId, backup) {
  const get = async (localPort) =>
    (
      await request({
        action: "download",
        url,
        localPort,
        sendId,
        client: "happ",
      })
    ).body;
  // Для активной подписки запрос идёт через её выход. При OFF не трогаем PAC.
  if (active) return get(active.port);
  try {
    return await get(0);
  } catch (e) {
    if (!backup || !e.message.startsWith("Сетевая ошибка")) throw e;
    const relay = await request(
      { action: "start", profile: await openSecret(backup.secret) },
      true,
    );
    try {
      return await get(relay.port);
    } finally {
      relay.channel.disconnect();
    }
  }
}
export async function probeCore(p) {
  const result = await request({
    action: "check",
    profile: await openSecret(p.secret),
  });
  return {
    alive: !!result.ip,
    latencyMs: result.ip ? result.ms : null,
    exitIp: result.ip || "",
    checkedAt: Date.now(),
  };
}
export async function startCore(p) {
  if (active?.secret === p.secret) return active.port;
  const r = await request(
    { action: "start", profile: await openSecret(p.secret) },
    true,
  );
  if (!Number.isInteger(r.port) || r.port < 1024 || r.port > 65535) {
    r.channel.disconnect();
    throw Error("Xray не вернул локальный порт.");
  }
  const previous = active;
  active = { channel: r.channel, secret: p.secret, port: r.port };
  previous?.channel.disconnect();
  return r.port;
}
export function stopCore() {
  const previous = active;
  active = null;
  previous?.channel.disconnect();
}
export async function verifyCore() {
  return (await request({ action: "version" })).version;
}
