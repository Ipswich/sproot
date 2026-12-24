import { fileURLToPath, URL } from "node:url";
import { loadEnv, Plugin } from "vite";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

/**
 * Serves `/telemetry-config.js` with tracing on, as the gateway does when an OTLP endpoint is set.
 * Without an endpoint the file in `public/`, with tracing off, is served instead.
 */
function telemetryConfigPlugin(
  otlpEndpoint: string,
  environment: string,
): Plugin {
  const script = `window.sprootTelemetry = ${JSON.stringify({ enabled: true, environment })};\n`;
  return {
    name: "sproot-telemetry-config",
    configureServer(server) {
      server.middlewares.use("/telemetry-config.js", (_request, response) => {
        response.setHeader("Content-Type", "text/javascript");
        response.setHeader("Cache-Control", "no-cache");
        response.end(script);
      });
      server.config.logger.info(`Browser traces are sent to ${otlpEndpoint}`);
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // The empty prefix loads every key, not only VITE_ ones.
  const env = loadEnv(mode, fileURLToPath(new URL(".", import.meta.url)), "");
  const otlpEndpoint = env["OTEL_EXPORTER_OTLP_ENDPOINT"]
    ?.trim()
    .replace(/\/+$/, "");

  return {
    plugins: [
      react(),
      ...(otlpEndpoint ? [telemetryConfigPlugin(otlpEndpoint, mode)] : []),
    ],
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
        ...(otlpEndpoint
          ? {
              "/otlp/v1/traces": {
                target: otlpEndpoint,
                changeOrigin: true,
                rewrite: (path: string) => path.replace(/^\/otlp/, ""),
              },
            }
          : {}),
      },
    },
    test: {
      environment: "jsdom",
      include: ["src/**/test/*.spec.{ts,tsx}"],
      setupFiles: ["./src/test/setup.ts"],
      testTimeout: 20000,
      restoreMocks: true,
      unstubGlobals: true,
      coverage: {
        provider: "v8",
        include: ["src/**/*.{ts,tsx}"],
        exclude: ["src/**/test/**"],
        reporter: ["text"],
      },
    },
    define: {},
    css: {
      modules: {},
    },
  };
});
