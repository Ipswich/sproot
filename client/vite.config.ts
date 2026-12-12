import { fileURLToPath, URL } from "node:url";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // The empty prefix loads every key, not only VITE_ ones.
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
    server: {
      proxy: {
        "/api/": {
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
