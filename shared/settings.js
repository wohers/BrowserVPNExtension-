export const defaults = {
  mode: "all",
  domains: [],
  interval: 10,
  updateHours: 6,
  fallback: "switch",
  rtc: true,
  limit: 100,
};
export function validate(o) {
  if (o && o.updateHours === undefined)
    o = { ...o, updateHours: defaults.updateHours };
  if (
    !o ||
    !["all", "allow", "bypass"].includes(o.mode) ||
    !["switch", "notify"].includes(o.fallback) ||
    typeof o.rtc !== "boolean" ||
    !Number.isInteger(o.interval) ||
    o.interval < 1 ||
    o.interval > 1440 ||
    !Number.isInteger(o.updateHours) ||
    o.updateHours < 0 ||
    o.updateHours > 168 ||
    !Number.isInteger(o.limit) ||
    o.limit < 1 ||
    o.limit > 500 ||
    !Array.isArray(o.domains) ||
    o.domains.length > 500
  )
    throw Error("Проверьте настройки, интервал и лимиты.");
  const domains = o.domains.map((x) => {
    if (
      typeof x !== "string" ||
      !/^(?:\*\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*$/i.test(x.trim()) ||
      x.length > 253
    )
      throw Error("Допустимы домены вида example.com или *.example.com.");
    return x.trim().toLowerCase();
  });
  if (o.mode === "allow" && !domains.length)
    throw Error("Укажите хотя бы один домен.");
  return {
    ...Object.fromEntries(Object.keys(defaults).map((k) => [k, o[k]])),
    domains,
  };
}
