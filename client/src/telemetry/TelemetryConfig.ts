/** Where the gateway, or the Vite dev server, forwards browser spans to the collector. */
export const TRACES_PATH = "/otlp/v1/traces";

/** Written into `/telemetry-config.js` by the gateway at startup. */
export interface SprootTelemetryConfig {
  enabled: boolean;
  environment?: string;
}

declare global {
  interface Window {
    sprootTelemetry?: SprootTelemetryConfig;
  }
}

export function getTelemetryConfig(): SprootTelemetryConfig {
  return window.sprootTelemetry ?? { enabled: false };
}

/**
 * Starts browser tracing when the gateway says it is on. The tracing code is loaded only then,
 * and a failure to start it never stops the app.
 */
export async function startTelemetryIfEnabledAsync(): Promise<void> {
  const config = getTelemetryConfig();
  if (!config.enabled) {
    return;
  }
  try {
    const { startBrowserTelemetryAsync } = await import("./BrowserTelemetry");
    await startBrowserTelemetryAsync(config);
  } catch (error) {
    console.warn("Could not start browser telemetry", error);
  }
}
