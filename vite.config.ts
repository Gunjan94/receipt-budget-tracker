import { defineConfig, type Plugin } from "vitest/config";
import react from "@vitejs/plugin-react";

// In production builds, lock the page to same-origin resources. This makes any accidental
// third-party runtime request fail loudly in the browser tests instead of silently working.
const CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; " +
  "style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' blob: data:; object-src 'none'; base-uri 'none'";

const cspPlugin = (): Plugin => ({
  name: "inject-csp",
  apply: "build",
  transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP }, injectTo: "head-prepend" }],
});

export default defineConfig({
  plugins: [react(), cspPlugin()],
  server: { host: "127.0.0.1" },
  build: { chunkSizeWarningLimit: 1500 },
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.ts"],
  },
});
