import react from "@vitejs/plugin-react";
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// MediaPipe resolves its model and WASM files at runtime, including offline kiosks.
const segment = "node_modules/@mediapipe/selfie_segmentation";
mkdirSync("public/segment", { recursive: true });
for (const file of readdirSync(segment).filter(name => name.startsWith("selfie_segmentation"))) {
  copyFileSync(segment + "/" + file, "public/segment/" + file);
}
copyFileSync("node_modules/typescript/LICENSE.txt", "public/segment/Apache-2.0.txt");

export default defineConfig(({ mode }) => ({
  ...(mode === "kiosk" || mode === "booth" ? { define: {
    "import.meta.env.VITE_OPERATOR_PIN": JSON.stringify(""),
    "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(""),
    "import.meta.env.VITE_SUPABASE_ANON_KEY": JSON.stringify(""),
  } } : {}),
  plugins: [
    react(),
    ...(mode === "kiosk" || mode === "booth" ? [] : [VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon-192.svg", "icon-512.svg"],
      manifest: {
        name: "해솔네컷",
        short_name: "해솔네컷",
        description: "차의대 해솔네컷 포토 키오스크",
        theme_color: "#194bff",
        background_color: "#ffffff",
        display: "fullscreen",
        orientation: "any",
        start_url: "/",
        icons: [
          {
            src: "/icon-192.svg",
            sizes: "192x192",
            type: "image/svg+xml",
            purpose: "any maskable"
          },
          {
            src: "/icon-512.svg",
            sizes: "512x512",
            type: "image/svg+xml",
            purpose: "any maskable"
          }
        ]
      },
      workbox: {
        // Bundle the kiosk fonts and all active print assets for offline use.
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        globPatterns: ["**/*.{js,css,html,svg,png,mp3,m4a,woff2,ttf,otf,wasm,tflite,binarypb,data}"],
        navigateFallbackDenylist: [/^\/api\//]
      }
    })])
  ],
  optimizeDeps: { entries: ["index.html"] },
  server: {
    proxy: { "/api/self": { target: "http://127.0.0.1:8790", changeOrigin: true,
      configure: proxy => proxy.on("proxyReq", (req, source) => {
        // Never re-label a third-party request as originating from the preview.
        if (source.headers.origin === "http://" + source.headers.host)
          req.setHeader("origin", "http://127.0.0.1:8790");
      }) } },
    watch: { ignored: ["**/dist-kiosk/**", "**/local-kiosk/data/**", "**/local-kiosk/test-output/**"] },
    port: 5173
  },
  build: { outDir: mode === "kiosk" ? "dist-kiosk" : "dist" }
}));
