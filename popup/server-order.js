import { blocked } from "../background/routes.js";

// Сортируем только индексы для отображения. На исходный порядок опираются
// активное подключение и очередь проверок.
export function serverOrder(list, ff) {
  return list
    .map((p, index) => {
      const h = p.health;
      const unavailable = blocked(p, ff) || h?.alive === false;
      const measured = h?.alive && Number.isFinite(h.latencyMs);
      return {
        index,
        favorite: p.favorite ? 1 : 0,
        group: unavailable ? 2 : measured ? 0 : 1,
        ms: measured && !unavailable ? h.latencyMs : 0,
      };
    })
    .sort(
      (a, b) =>
        b.favorite - a.favorite ||
        a.group - b.group ||
        a.ms - b.ms ||
        a.index - b.index,
    )
    .map(({ index }) => index);
}
