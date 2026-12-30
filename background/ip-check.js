export const ipHost = "api.ipify.org";
export async function checkIP() {
  const res = await fetch(
    "https://" + ipHost + "?format=json&nonce=" + crypto.randomUUID(),
    {
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(6500),
    },
  );
  if (!res.ok) throw Error("HTTP " + res.status);
  const { ip } = await res.json();
  if (typeof ip !== "string" || !/^([0-9.]+|[0-9a-f:]+)$/i.test(ip))
    throw Error("Неверный IP");
  return ip;
}
