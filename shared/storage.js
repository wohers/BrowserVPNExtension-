import api from "webextension-polyfill";
import { defaults } from "./settings.js";
/* global IS_FIREFOX */
export const ff = typeof IS_FIREFOX !== "undefined" && IS_FIREFOX;
export const read = async () =>
  (await api.storage.local.get("state")).state ?? {
    list: [],
    selected: 0,
    enabled: false,
    auto: false,
    settings: defaults,
    queue: [],
    ip: "",
    error: "",
  };
export const save = (state) => api.storage.local.set({ state });
// Неэкспортируемый ключ хранится отдельно от зашифрованных записей.
let ready;
function key() {
  return (ready ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("vault", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("keys");
    request.onerror = () => reject(Error("Нет доступа к хранилищу ключей."));
    request.onsuccess = async () => {
      try {
        const db = request.result;
        const candidate = await crypto.subtle.generateKey(
          { name: "AES-GCM", length: 256 },
          false,
          ["encrypt", "decrypt"],
        );
        const tx = db.transaction("keys", "readwrite"),
          store = tx.objectStore("keys"),
          get = store.get("local");
        get.onsuccess = () => {
          if (!get.result) store.put(candidate, "local");
        };
        tx.oncomplete = () => resolve(get.result || candidate);
        tx.onabort = () => reject(Error("Ошибка записи ключа."));
      } catch (e) {
        reject(e);
      }
    };
  }));
}
export async function seal(value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      await key(),
      new TextEncoder().encode(JSON.stringify(value)),
    ),
  );
  let data = "";
  for (const b of [...iv, ...bytes]) data += String.fromCharCode(b);
  return btoa(data);
}
export async function openSecret(token) {
  const bytes = Uint8Array.from(atob(token), (x) => x.charCodeAt(0));
  return JSON.parse(
    new TextDecoder().decode(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: bytes.slice(0, 12) },
        await key(),
        bytes.slice(12),
      ),
    ),
  );
}
