import { defaults } from "../shared/settings.js";
export const updatePeriod = (s) =>
  (s.settings.updateHours ?? defaults.updateHours) * 3600000;
export function nextUpdate(s) {
  if (!s.source || !updatePeriod(s)) return null;
  return s.retryAt || (s.updatedAt || 0) + updatePeriod(s);
}
export function failure(s, error, now = Date.now()) {
  s.updateError = error.message;
  s.retryAt =
    now +
    Math.min(
      updatePeriod(s),
      /HWID|лимит устройств/i.test(error.message) ? updatePeriod(s) : 900000,
    );
}
function sameEndpoint(a, b) {
  return a.type === b.type && a.host === b.host && a.port === b.port;
}
// Сохраняем ключ активного процесса и результаты измерений при перестановке серверов.
// Если узел удалён, сохраняем его только до смены маршрута или OFF.
export async function mergeList(s, list, reload, store, ff, blocked) {
  const current = reload ? s.list[s.selected] : null;
  const previous = reload ? [...s.list] : [];
  // При повторном импорте файла и смене ключей сохраняем отметку по имени и адресу.
  const favorites = s.list.filter((p) => p.favorite);
  let selected = -1;
  for (const [index, p] of list.entries()) {
    const token = p.profile ? "secret" : p.credentials ? "auth" : null;
    const plain = p.profile || p.credentials;
    const candidates = previous.filter(
      (old) =>
        sameEndpoint(p, old) &&
        !!old.secret === !!p.profile &&
        !!old.auth === !!p.credentials,
    );
    let found;
    for (const old of candidates) {
      if (
        token &&
        JSON.stringify(await store.openSecret(old[token])) !==
          JSON.stringify(plain)
      )
        continue;
      found = old;
      if (old === current || old.name === p.name) break;
    }
    if (found) {
      previous.splice(previous.indexOf(found), 1);
      if (found === current) selected = index;
      if (found.health) p.health = found.health;
    }
    const favorite =
      found ||
      favorites.find((old) => sameEndpoint(old, p) && old.name === p.name);
    if (favorite?.favorite) {
      const pos = favorites.indexOf(favorite);
      if (pos >= 0) {
        p.favorite = true;
        favorites.splice(pos, 1);
      }
    }
    if (token) p[token] = found?.[token] || (await store.seal(plain));
    delete p.profile;
    delete p.credentials;
  }
  if (selected < 0 && current && s.enabled) {
    selected = list.length;
    list.push({ ...current, retired: true });
  } else if (selected < 0) {
    const replacement = current
      ? list.findIndex((p) => sameEndpoint(p, current) && !blocked(p, ff))
      : -1;
    selected =
      replacement >= 0
        ? replacement
        : Math.max(
            0,
            list.findIndex((p) => !blocked(p, ff)),
          );
  }
  s.list = list;
  s.selected = selected;
}
export function discardRetired(s) {
  const i = s.list.findIndex((p) => p.retired);
  if (i < 0 || (s.enabled && s.selected === i)) return;
  s.list.splice(i, 1);
  if (s.selected === i) s.selected = 0;
  else if (s.selected > i) s.selected--;
  s.queue = s.queue.filter((j) => j !== i).map((j) => (j > i ? j - 1 : j));
}
