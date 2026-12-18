import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig(({ mode }) => ({
  ...(mode === "kiosk" ? { define: {
    "import.meta.env.VITE_OPERATOR_PIN": JSON.stringify(""),
    "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(""),
    "import.meta.env.VITE_SUPABASE_ANON_KEY": JSON.stringify(""),
  } } : {}),
  plugins: [
    react(),
    ...(mode === "kiosk" ? [] : [VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon-192.svg", "icon-512.svg"],
      manifest: {
        name: "해솔네컷",
        short_name: "해솔네컷",
        description: "차의대 해솔네컷 포토 키오스크",
        theme_color: "#2861ee",
        background_color: "#f5f7fb",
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
        globPatterns: ["**/*.{js,css,html,svg,png,mp3,m4a,woff2,ttf,otf}"]
      }
    })])
  ],
  optimizeDeps: { entries: ["index.html"] },
  server: {
    watch: { ignored: ["**/dist-kiosk/**", "**/local-kiosk/data/**", "**/local-kiosk/test-output/**"] },
    port: 5173
  },
  build: { outDir: mode === "kiosk" ? "dist-kiosk" : "dist" }
}));
