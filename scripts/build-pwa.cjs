const fs = require("node:fs");
const path = require("node:path");
const { PNG } = require("pngjs");
const { generateSW } = require("workbox-build");

// Draw the four-cut mark at launcher resolution, with extra inset for masked icons.
function icon(size, masked, studio) {
  const png = new PNG({ width: size, height: size });
  const blue = studio ? [91, 64, 225] : [25, 75, 255];
  const unit = 54 / size / (masked ? 0.74 : 1);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5 - size / 2) * unit;
    const v = (y + 0.5 - size / 2) * unit;
    const dx = Math.abs(Math.abs(u) - 10.5);
    const dy = Math.abs(Math.abs(v) - 10.5);
    const d = u > 0 && v < 0
      ? Math.sqrt(2 * ((10.5 - dx) ** 2 + (10.5 - dy) ** 2)) - 15
      : 5 - Math.hypot(Math.max(0, dx - 3.5), Math.max(0, dy - 3.5));
    const mix = u > 0 && v < 0 && Math.max(dx, dy) > 10.5 ? 0 : Math.max(0, Math.min(1, d / unit + 0.5));
    const offset = (y * size + x) * 4;
    blue.forEach((c, i) => { png.data[offset + i] = Math.round(c + (255 - c) * mix); });
    png.data[offset + 3] = 255;
  }
  return PNG.sync.write(png);
}

module.exports = async function buildPwa(dir, studio) {
  const write = (name, data) => fs.writeFileSync(path.join(dir, name), data);
  const start = studio ? "/self/" : "/";
  const title = studio ? "셀프 프레임" : "해솔네컷";
  const icons = [192, 512, "maskable"].map(key => {
    const masked = key === "maskable";
    const size = masked ? 512 : key;
    const name = "app-" + key + ".png";
    write(name, icon(size, masked, studio));
    return { src: "/" + name, sizes: size + "x" + size, type: "image/png", purpose: masked ? "maskable" : "any" };
  });
  write("manifest.webmanifest", JSON.stringify({
    id: start, start_url: start, scope: "/", lang: "ko", name: studio ? "해솔네컷 셀프 프레임" : title,
    short_name: title, icons, display: "standalone", orientation: "any",
    background_color: "#ffffff", theme_color: "#194bff",
    shortcuts: studio ? [{ name: "프레임 만들기", url: "/self/design" }, { name: "게시판", url: "/self/board" }] : [],
  }));
  write("register-sw.js", 'if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(console.error);\n');
  const html = fs.readFileSync(path.join(dir, "index.html"), "utf8")
    .replace(/^\s*<(?:link rel="apple-touch-icon"|meta name="apple-mobile-web-app-(?:capable|title)")[^>]*>/gm, "");
  write("index.html", html.replace("</head>", [
    '<link rel="manifest" href="/manifest.webmanifest">',
    '<link rel="apple-touch-icon" href="/app-192.png">',
    '<meta name="apple-mobile-web-app-capable" content="yes">',
    '<meta name="apple-mobile-web-app-title" content="' + title + '">',
    '<script defer src="/register-sw.js"></script>', "</head>",
  ].join("\n    ")));

  // Only build-time assets. Camera shots, searches, AI responses and board
  // entries never enter the service worker cache. Update between sessions.
  const { warnings, count } = await generateSW({
    globDirectory: dir, swDest: path.join(dir, "sw.js"),
    globPatterns: ["**/*"], globIgnores: ["sw.js", "workbox-*.js", "**/*.map"],
    maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
    navigateFallback: "/index.html",
    navigateFallbackAllowlist: studio ? [/^\/self(?:\/(?:design|board|admin)?\/?)?(?:\?|$)/] : [/^\/(?:\?|$)/],
    cleanupOutdatedCaches: true, clientsClaim: true, inlineWorkboxRuntime: true,
    sourcemap: false,
  });
  if (warnings.length) throw new Error(warnings.join("\n"));
  console.log("PWA ready:", title, count, "static files");
};
