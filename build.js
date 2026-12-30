import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";
import { PNG } from "pngjs";
import { zipSync } from "fflate";
fs.mkdirSync("icons", { recursive: true });
for (const width of [16, 48, 128]) {
  const png = new PNG({ width, height: width });
  for (let y = 0; y < width; y++)
    for (let x = 0; x < width; x++) {
      const a = ((x + 0.5) * 32) / width,
        b = ((y + 0.5) * 32) / width;
      const dot = (i, j) => Math.hypot(a - i, b - j);
      const line = Math.abs(a + b - 32) < 2 && a >= 9 && a <= 23;
      const ink = dot(9, 23) < 4 || dot(23, 9) < 4 || line;
      const visible =
        Math.hypot(
          Math.max(0, Math.abs(a - 16) - 8),
          Math.max(0, Math.abs(b - 16) - 8),
        ) <= 8;
      png.data.set(
        ink ? [99, 245, 194, 255] : [19, 34, 54, visible ? 255 : 0],
        4 * (y * width + x),
      );
    }
  fs.writeFileSync("icons/icon" + width + ".png", PNG.sync.write(png));
}
for (const target of ["chrome", "firefox"]) {
  const ff = target === "firefox",
    dir = "dist/" + target;
  const manifest = JSON.parse(fs.readFileSync("manifest.json"));
  if (ff) {
    delete manifest.minimum_chrome_version;
    manifest.background = { scripts: ["background/background-firefox.js"] };
    manifest.permissions = manifest.permissions
      .filter((x) => x !== "webRequestAuthProvider")
      .concat("webRequestBlocking");
    manifest.browser_specific_settings = {
      gecko: {
        id: "proxy-from-subscription@local.extension",
        strict_min_version: "142.0",
        data_collection_permissions: { required: ["none"] },
      },
    };
  }
  const entries = [
    ff ? "background/background-firefox.js" : "background/service-worker.js",
    "popup/popup.js",
    "options/options.js",
    "background/webrtc.js",
  ];
  await build({
    entryPoints: entries,
    bundle: true,
    outdir: dir,
    format: "iife",
    target: "es2022",
    define: { IS_FIREFOX: String(ff) },
    legalComments: "inline",
  });
  fs.writeFileSync(dir + "/manifest.json", JSON.stringify(manifest, null, 2));
  for (const file of [
    "icons",
    "_locales",
    "popup/popup.html",
    "popup/popup.css",
    "options/options.html",
  ])
    fs.cpSync(file, dir + "/" + file, { recursive: true });
  for (const subset of ["latin", "cyrillic"]) {
    const name = "inter-" + subset + "-wght-normal.woff2";
    fs.copyFileSync(
      "node_modules/@fontsource-variable/inter/files/" + name,
      dir + "/popup/" + name,
    );
  }
  for (const lib of [
    "webextension-polyfill",
    "yaml",
    "lucide",
    "@fontsource-variable/inter",
  ]) {
    const base = "node_modules/" + lib + "/";
    fs.copyFileSync(
      base + fs.readdirSync(base).find((x) => /^license/i.test(x)),
      dir + "/" + path.basename(lib) + "-LICENSE.txt",
    );
  }
  const files = {};
  for (const file of fs.readdirSync(dir, { recursive: true }))
    if (fs.statSync(path.join(dir, file)).isFile())
      files[file.replaceAll("\\", "/")] = fs.readFileSync(path.join(dir, file));
  fs.writeFileSync(target + ".zip", zipSync(files));
}
