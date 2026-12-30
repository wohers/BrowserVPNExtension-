import fs from "node:fs";
import { zipSync, unzipSync } from "fflate";
const source = {},
  windows = {};
function include(dst, name) {
  if (fs.statSync(name).isDirectory()) {
    for (const f of fs.readdirSync(name)) include(dst, name + "/" + f);
  } else dst[name] = fs.readFileSync(name);
}
// В пакет попадает только перечисленное. Локальные манифесты с путями машины не распространяются.
for (const name of [
  "background",
  "shared",
  "options",
  "popup",
  "icons",
  "_locales",
  "tests",
  "smoke.js",
  "updates-smoke.js",
  "ui-smoke.js",
  "screenshots.js",
  "live.js",
  "build.js",
  "package-release.js",
  "eslint.config.js",
  "package.json",
  "package-lock.json",
  "manifest.json",
  "README.md",
  ".gitignore",
  "native/Host.cs",
  "native/Setup.cs",
  "native/build-setup.ps1",
  "native/build.ps1",
  "native/install.ps1",
  "native/README.md",
])
  include(source, name);
for (const name of [
  "dist/chrome",
  "dist/firefox",
  "icons/icon128.png",
  "native/bin/ProxyHost.exe",
  "native/bin/xray.exe",
  "native/bin/LICENSE",
  "native/bin/README.md",
  "native/install.ps1",
  "native/README.md",
  "README.md",
])
  include(windows, name);
for (const name of [
  "docs/guide.md",
  "docs/screenshots/popup-dark.png",
  "docs/screenshots/popup-light.png",
  "docs/screenshots/routing.png",
]) {
  include(source, name);
  include(windows, name);
}
for (const [name, files] of [
  ["ProxyFromSubscription-source.zip", source],
  ["ProxyFromSubscription-Windows-x64.zip", windows],
]) {
  const bytes = zipSync(files, { level: 6 });
  const unpacked = unzipSync(bytes);
  for (const [path, data] of Object.entries(files))
    if (!data.equals(unpacked[path])) throw Error(path);
  fs.writeFileSync(name, bytes);
  console.log(name, Object.keys(files).length, "files verified");
}
