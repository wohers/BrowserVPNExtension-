import api from "webextension-polyfill";
document.getElementById("loadServers").onclick = async () => {
  const output = document.getElementById("result");
  try {
    const f = document.getElementById("servers").files[0];
    if (!f || f.size > 5242880) throw Error("Выберите файл до 5 МиБ.");
    const r = await api.runtime.sendMessage({
      action: "load",
      format: "text",
      input: await f.text(),
    });
    if (r.error) throw Error(r.error);
    output.textContent = "Серверы загружены. Откройте расширение для выбора.";
  } catch (e) {
    output.textContent = e.message;
  }
};
import { read } from "../shared/storage.js";
import { validate, defaults } from "../shared/settings.js";
const el = (id) => document.getElementById(id),
  out = document.querySelector("form output");
function fill(o) {
  el("updateHours").value = o.updateHours ?? defaults.updateHours;
  for (const k of ["mode", "interval", "fallback", "limit"]) el(k).value = o[k];
  el("rtc").checked = o.rtc;
  el("domains").value = o.domains.join("\n");
}
function values() {
  return validate({
    mode: el("mode").value,
    domains: el("domains")
      .value.split("\n")
      .filter((x) => x.trim()),
    rtc: el("rtc").checked,
    interval: +el("interval").value,
    updateHours: +el("updateHours").value,
    limit: +el("limit").value,
    fallback: el("fallback").value,
  });
}
function status(s) {
  el("status").textContent = s.protected
    ? "Защита WebRTC включена"
    : "Защита WebRTC сейчас не действует";
}
read().then((s) => {
  fill(s.settings);
  status(s);
});
api.storage.onChanged.addListener((c) => {
  if (c.state) status(c.state.newValue);
});
document.querySelector("form").onsubmit = async (e) => {
  e.preventDefault();
  try {
    const r = await api.runtime.sendMessage({
      action: "settings",
      settings: values(),
    });
    out.textContent = r.error || "Сохранено";
  } catch (err) {
    out.textContent = err.message;
  }
};
el("export").onclick = () => {
  try {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(values(), null, 2)], {
        type: "application/json",
      }),
    );
    a.download = "settings.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } catch (e) {
    out.textContent = e.message;
  }
};
el("import").onchange = async (e) => {
  try {
    const f = e.target.files[0];
    if (!f || f.size > 200000) throw Error();
    fill(validate(JSON.parse(await f.text())));
    out.textContent = "Проверьте и сохраните настройки.";
  } catch {
    out.textContent = "Некорректный файл настроек.";
  }
};
