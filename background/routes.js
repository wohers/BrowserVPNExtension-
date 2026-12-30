import { ipHost } from "./ip-check.js";
export function blocked(p, ff) {
  return !!(p.auth && (p.type === "socks4" || (!ff && p.type === "socks5")));
}
export function matches(host, { mode, domains }) {
  host = host.toLowerCase().replace(/\.$/, "");
  const hit = domains.some((x) =>
    x.startsWith("*.") ? host.endsWith(x.slice(1)) : host === x,
  );
  return mode === "all" || (mode === "allow" ? hit : !hit);
}
const directive = (p) =>
  ({ http: "PROXY", https: "HTTPS", socks4: "SOCKS4", socks5: "SOCKS5" })[
    p.type
  ] +
  " " +
  p.host +
  ":" +
  p.port;
export function config(s, probe) {
  const selected = s.enabled ? s.list[s.selected] : null;
  const p =
    selected?.type === "vless"
      ? { type: "http", host: "127.0.0.1", port: s.localPort || 1 }
      : selected;
  if (!probe && !p) return null;
  if (!probe && p.auth && s.settings.mode === "all") {
    const { type: scheme, host, port } = p;
    return {
      mode: "fixed_servers",
      rules: { singleProxy: { scheme, host, port } },
    };
  }
  // В PAC попадают только нормализованные хосты и маски. Паролей здесь нет.
  const quote = JSON.stringify;
  const test =
    s.settings.domains
      .map((x) => "shExpMatch(host," + quote(x) + ")")
      .join("||") || "false";
  const through =
    s.settings.mode === "all"
      ? "true"
      : s.settings.mode === "allow"
        ? test
        : "!(" + test + ")";
  const data =
    'function FindProxyForURL(url,host){host=host.toLowerCase().replace(/\\.$/,"");' +
    (probe
      ? "if(host===" +
        quote(ipHost) +
        ")return " +
        quote(directive(probe)) +
        ";"
      : "") +
    (p ? "if(" + through + ")return " + quote(directive(p)) + ";" : "") +
    'return "DIRECT";}';
  return { mode: "pac_script", pacScript: { mandatory: true, data } };
}
export function fastest(s, ff) {
  return s.list.reduce(
    (i, p, j) =>
      !p.retired &&
      !blocked(p, ff) &&
      p.health?.alive &&
      (i < 0 || p.health.latencyMs < s.list[i].health.latencyMs)
        ? j
        : i,
    -1,
  );
}
