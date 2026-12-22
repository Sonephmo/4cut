const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const site = path.join(root, "release", "web-booth");
const output = path.join(site, "public");
const studio = "https://haesol-self.vercel.app";

async function buildBooth() {
  const { build } = await import("vite");
  await build({
    root,
    mode: "booth",
    envFile: false,
    define: { "import.meta.env.VITE_SELF_STUDIO_URL": JSON.stringify(studio + "/self/") },
    build: { outDir: output, emptyOutDir: true, copyPublicDir: false },
  });

  // Never publish local print samples, untracked artwork or private kiosk settings.
  const assets = execFileSync("git", ["ls-files", "-z", "--", "public"], { cwd: root, encoding: "utf8" });
  for (const file of assets.split("\0").filter(Boolean)) {
    if (!/^public\/(?:design-assets\/.+\.(?:svg|png|webp|jpe?g|m4a|mp3|ttf|woff2|otf)|icon-\d+\.svg)$/i.test(file)
      || !fs.lstatSync(path.join(root, file)).isFile()) throw new Error("Unexpected public asset: " + file);
    const destination = path.join(site, file);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(root, file), destination);
  }

  await require("./build-pwa.cjs")(output, false);
  const config = {
    framework: null,
    outputDirectory: "public",
    redirects: [
      { source: "/self", destination: studio + "/self/", permanent: false },
      { source: "/self/", destination: studio + "/self/", permanent: false },
      { source: "/self/:path*", destination: studio + "/self/:path*", permanent: false },
    ],
    headers: [{ source: "/(.*)", headers: [
      { key: "Permissions-Policy", value: "camera=(self), microphone=()" },
      { key: "Content-Security-Policy", value: "default-src 'self'; img-src 'self' blob: data: " + studio + "; connect-src 'self' blob: http://127.0.0.1:18787 " + studio + "; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'" },
    ] }],
  };
  fs.writeFileSync(path.join(site, "vercel.json"), JSON.stringify(config, null, 2) + "\n");
  fs.writeFileSync(path.join(site, ".vercelignore"), ".env*\n.vercel/\n**/.env*\n**/.vercel/\nnode_modules/\n");
  console.log("Prepared the web booth in release/web-booth.");
}

buildBooth().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
