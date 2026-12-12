import { fileURLToPath, URL } from "node:url";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // The empty prefix loads unprefixed keys too. API_PROXY_TARGET has no VITE_ prefix on purpose,
  // so it stays in this config and never reaches the client bundle.
  const env = loadEnv(mode, fileURLToPath(new URL(".", import.meta.url)), "");

  return {
    plugins: [react()],
    build: {
      cssMinify: "esbuild",
    },
    resolve: {
      alias: {
        "@sproot/common": fileURLToPath(
          new URL("../common/src", import.meta.url),
        ),
      },
    },
    // Dev server only. The client calls the API on its own origin, and this forwards those
    // calls to the backend, so no machine address ever needs to be configured or committed.
    server: {
      proxy: {
        "/api": {
          target: env["API_PROXY_TARGET"] || "http://localhost:3000",
          changeOrigin: true,
        },
      },
    },
    define: {},
    css: {
      modules: {},
    },
  };
});
