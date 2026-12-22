const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const site = path.join(root, "release", "web-booth");
const output = path.join(site, "public");
const studio = "https://haesol-self.vercel.app";

const printServer = "https://iqazxifybeihtqbjxvkd.supabase.co";

async function buildBooth() {
  const keyFile = path.join(root, "release", "booth-anon.txt");
  const anon = (process.env.BOOTH_PRINT_ANON_KEY || (fs.existsSync(keyFile) ? fs.readFileSync(keyFile,"utf8") : "")).trim();
  if (anon) {
    const claims = JSON.parse(Buffer.from(anon.split(".")[1], "base64url").toString());
    if (claims.role !== "anon" || printServer !== "https://" + claims.ref + ".supabase.co")
      throw Error("Expected the public print project anon key");
  } else console.warn("No BOOTH_PRINT_ANON_KEY: download-only build.");
  const { build } = await import("vite");
  await build({
    root,
    mode: "booth",
    envFile: false,
    define: {
      "import.meta.env.BOOTH_PRINT_SERVER": JSON.stringify(printServer),
      "import.meta.env.BOOTH_PRINT_ANON_KEY": JSON.stringify(anon),
      "import.meta.env.VITE_SELF_STUDIO_URL": JSON.stringify(studio + "/self/") },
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
      { key: "Content-Security-Policy", value: "default-src 'self'; img-src 'self' blob: data: " + studio + "; connect-src 'self' blob: " + printServer + " " + studio + "; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'" },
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
