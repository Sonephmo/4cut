const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const site = path.join(root, "release", "self-studio");
const modules = path.join(root, "node_modules");
const kiosk = path.join(root, "local-kiosk");
const assets = path.join(root, "public", "design-assets");
const fonts = ["Eulyoo_font_201204/Eulyoo1945-Regular.otf", "GowunDodum-Regular.ttf", "HwaYangYunHwaR.ttf"];

function copy(source, relative) {
  const destination = path.join(site, relative);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
}

function copyFiles(directory, pattern, target) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isFile() && pattern.test(entry.name)) {
      copy(path.join(directory, entry.name), path.join(target, entry.name));
    }
  }
}

function write(relative, contents) {
  const destination = path.join(site, relative);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const text = typeof contents === "string" ? contents : JSON.stringify(contents, null, 2);
  fs.writeFileSync(destination, text + "\n");
}

async function buildStudio() {
  const { build } = await import("vite");
  const { default: react } = await import("@vitejs/plugin-react");
  const entry = path.join(root, "src", "self");
  if (!fs.existsSync(path.join(kiosk, "fal-runtime.bundle.mjs"))) {
    throw new Error("Run node scripts/build-ai.cjs before building the studio.");
  }

  // Only the generated static directory can be emptied. The linked site root
  // may contain private local configuration that must survive each build.
  await build({
    root: entry,
    configFile: false,
    envFile: false,
    publicDir: false,
    plugins: [react()],
    build: {
      outDir: path.join(site, "public"),
      emptyOutDir: true,
      rollupOptions: {
        input: path.join(entry, "index.html"),
        external: fonts.map(file => "/design-assets/" + file),
      },
    },
  });

  copy(path.join(root, "public/icon-192.svg"), "public/icon-192.svg");
  copyFiles(path.join(entry, "fonts"), /-OFL\.txt$/, "public/font-licenses");
  copyFiles(path.join(assets, "self"), /\.(?:png|svg|webp|jpe?g)$/i, "public/design-assets/self");
  copyFiles(path.join(assets, "haesol"), /\.svg$/i, "public/design-assets/haesol");
  for (const file of ["mascots/haesol.png", "studio-sample.png", ...fonts]) {
    copy(path.join(assets, file), "public/design-assets/" + file);
  }

  // Match the offline model used by vite.config.ts without running that config.
  copyFiles(path.join(modules, "@mediapipe/selfie_segmentation"), /^selfie_segmentation/, "public/segment");
  copy(path.join(modules, "typescript/LICENSE.txt"), "public/segment/Apache-2.0.txt");

  for (const file of [
    "self-cloud.mjs", "self-api.mjs", "self-blob.mjs", "self-frames.mjs", "self-ai.mjs",
    "self-naver.mjs", "self-photo.mjs", "booth-prompts.mjs",
    "fal-runtime.bundle.mjs", "FAL-CLIENT-LICENSE.txt", "PNGJS-LICENSE.txt",
  ]) copy(path.join(kiosk, file), "lib/" + file);
  for (const name of ["react", "react-dom", "scheduler", "lucide-react", "qrcode.react"]) {
    copy(path.join(modules, name, "LICENSE"), "lib/" + name + "-LICENSE.txt");
  }
  copy(path.join(modules, "pretendard/dist/LICENSE.txt"), "lib/pretendard-LICENSE.txt");
  copy(path.join(modules, "@vercel/blob/license.md"), "lib/vercel-blob-LICENSE.md");

  await require("./build-pwa.cjs")(path.join(site, "public"), true);
  write("api/self.mjs", 'export { default } from "../lib/self-cloud.mjs";');
  write("package.json", {
    name: "haesol-self-studio", version: "1.0.0", private: true, type: "module",
    engines: { node: "24.x" },
    dependencies: { "@vercel/blob": "3.0.1" },
  });
  write("vercel.json", {
    framework: null,
    outputDirectory: "public",
    redirects: [{ source: "/", destination: "/self/", permanent: false }],
    rewrites: [
      { source: "/self", destination: "/index.html" },
      { source: "/self/(.*)", destination: "/index.html" },
    ],
    functions: { "api/self.mjs": { maxDuration: 120 } },
  });
  write(".vercelignore", ".env*\n.vercel/\n**/.env*\n**/.vercel/\nnode_modules/");
  console.log("Prepared the public studio in release/self-studio.");
}

buildStudio().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
