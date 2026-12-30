// Из чужой конфигурации забираем только данные одного исходящего VLESS.
// Входы, правила маршрутизации, DNS, логи и пути файлов никогда не импортируются.
function endpoint(host, port, name, fields) {
  host = String(host ?? "").replace(/^\[([a-f0-9:]+)\]$/i, "$1");
  const {
    id,
    flow,
    security,
    network,
    encryption,
    serverName,
    publicKey,
    shortId,
    fingerprint,
    fragment,
  } = fields;
  if (
    !host ||
    host.length > 253 ||
    !/^([a-z0-9_-]+\.)*[a-z0-9_-]+$|^[0-9a-f:]+$/i.test(host) ||
    !Number.isInteger(+port) ||
    +port < 1 ||
    +port > 65535 ||
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id) ||
    !["tcp", "raw"].includes(network) ||
    security !== "reality" ||
    encryption !== "none" ||
    !["", "xtls-rprx-vision"].includes(flow) ||
    !serverName ||
    !/^[a-z0-9.-]{1,253}$/i.test(serverName) ||
    !/^[a-z0-9_-]{43}=?$/i.test(publicKey) ||
    !/^(?:[0-9a-f]{2}){0,8}$/i.test(shortId) ||
    !/^[a-z0-9_-]{1,32}$/i.test(fingerprint)
  )
    throw Error(
      "VLESS: нужны TCP, REALITY, UUID, SNI и корректный публичный ключ.",
    );
  return {
    type: "vless",
    host,
    port: +port,
    name: String(name || "VLESS REALITY").slice(0, 90),
    profile: {
      host,
      port: +port,
      id,
      flow,
      serverName,
      publicKey: publicKey.replace(/=$/, ""),
      shortId,
      fingerprint,
      fragment: !!fragment,
    },
  };
}
export function fromLink(raw) {
  try {
    const u = new URL(raw.replace(/&amp;/gi, "&"));
    const params = new Map(
      [...u.searchParams].map(([k, v]) => [k.toLowerCase(), v]),
    );
    const get = (...keys) => keys.map((k) => params.get(k)).find(Boolean) || "";
    if (u.protocol !== "vless:" || u.password || !u.port) throw Error();
    const network = (get("type", "network") || "tcp").toLowerCase();
    if (
      !["tcp", "raw"].includes(network) ||
      !["none", ""].includes(get("headertype").toLowerCase())
    )
      throw Error("VLESS: транспорт не TCP/raw.");
    const publicKey = get("pbk", "publickey", "password")
      .replace(/[ +]/g, "-")
      .replaceAll("/", "_");
    const security = (
      get("security") || (publicKey ? "reality" : "")
    ).toLowerCase();
    if (security !== "reality") throw Error("VLESS: требуется REALITY.");
    if (!publicKey || !get("sni", "servername"))
      throw Error("VLESS: отсутствует публичный ключ или SNI.");
    let name = u.hash.slice(1);
    try {
      name = decodeURIComponent(name);
    } catch {
      /* Процент в названии узла допустим. */
    }
    const id = decodeURIComponent(u.username).replace(
      /^([a-f\d]{8})([a-f\d]{4})([a-f\d]{4})([a-f\d]{4})([a-f\d]{12})$/i,
      "$1-$2-$3-$4-$5",
    );
    return endpoint(u.hostname, u.port, name, {
      id,
      flow: get("flow").toLowerCase(),
      security,
      network,
      encryption: get("encryption").toLowerCase() || "none",
      serverName: get("sni", "servername"),
      publicKey,
      shortId: get("sid", "shortid"),
      fingerprint: get("fp", "fingerprint") || "chrome",
    });
  } catch (e) {
    if (e.message.startsWith("VLESS:")) throw e;
    throw Error(
      "VLESS: повреждённая ссылка или транспорт отличается от TCP + REALITY.",
    );
  }
}
export function fromConfig(c) {
  if (!Array.isArray(c.outbounds))
    throw Error("VLESS: ожидается массив outbounds.");
  const list = [];
  for (const o of c.outbounds) {
    if (o?.protocol !== "vless") continue;
    const t = o.streamSettings ?? {},
      r = t.realitySettings ?? {};
    const masks = t.finalmask?.tcp ?? [];
    if (
      !Array.isArray(masks) ||
      masks.length > 1 ||
      masks.some(
        (m) =>
          m.type !== "fragment" ||
          m.settings?.packets !== "tlshello" ||
          m.settings?.length !== "10-20" ||
          m.settings?.interval !== "10-20",
      ) ||
      !["none", undefined].includes(t.tcpSettings?.header?.type)
    )
      throw Error("VLESS: неподдерживаемые параметры транспорта.");
    const nodes =
      o.settings?.vnext ??
      (o.settings?.address ? [{ ...o.settings, users: [o.settings] }] : []);
    for (const n of nodes) {
      for (const u of n.users ?? [])
        list.push(
          endpoint(n.address, n.port, o.tag || c.remarks, {
            id: u.id,
            flow: u.flow || "",
            security: t.security,
            network: t.network || "tcp",
            encryption: u.encryption || "none",
            serverName: r.serverName,
            publicKey: r.publicKey || r.password,
            shortId: r.shortId || "",
            fingerprint: r.fingerprint || "chrome",
            fragment: masks.length,
          }),
        );
    }
  }
  if (!list.length) throw Error("VLESS: в конфигурации нет серверов vnext.");
  return list;
}
