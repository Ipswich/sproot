import type { PyroscopeConfig } from "@pyroscope/nodejs";
import { DEFAULT_SERVICE_NAME } from "./Telemetry";

/**
 * The client's configuration without its source mapper, whose type differs between the package's
 * CommonJS and ES module builds.
 */
export type ProfilingConfig = Omit<PyroscopeConfig, "sourceMapper"> & { serverAddress: string };

export interface PyroscopeClient {
  init(config: ProfilingConfig): void;
  start(): void;
  stop(): Promise<void>;
}

export type ProfilingResult = { profiling: Profiling } | { error: unknown } | undefined;

/** Profiling runs only when a Pyroscope server is configured, and never under test. */
export function isProfilingEnabled(env: NodeJS.ProcessEnv): boolean {
  if (env["NODE_ENV"]?.toLowerCase() === "test") {
    return false;
  }
  return !!env["PYROSCOPE_SERVER_ADDRESS"]?.trim();
}

/**
 * Wall time profiles that also record CPU time, and heap profiles, named after the same service
 * as the other signals so Grafana can move between them. Frames from dependencies are named by
 * their path inside the package.
 */
export function getProfilingConfig(env: NodeJS.ProcessEnv): ProfilingConfig {
  const environmentName = env["NODE_ENV"]?.trim();
  return {
    appName: env["OTEL_SERVICE_NAME"]?.trim() || DEFAULT_SERVICE_NAME,
    serverAddress: env["PYROSCOPE_SERVER_ADDRESS"]?.trim() ?? "",
    tags: environmentName ? { "deployment.environment.name": environmentName } : {},
    wall: { collectCpuTime: true },
    shortenPaths: true,
  };
}

/** The running profiler, which sends a profile to Pyroscope every minute. */
export class Profiling {
  readonly #client: PyroscopeClient;
  readonly serverAddress: string;

  constructor(client: PyroscopeClient, serverAddress: string) {
    this.#client = client;
    this.serverAddress = serverAddress;
  }

  /** Stops profiling and sends what was recorded since the last profile. */
  stopAsync(): Promise<void> {
    return this.#client.stop();
  }
}

export async function loadPyroscopeAsync(): Promise<PyroscopeClient> {
  return (await import("@pyroscope/nodejs")).default;
}

/**
 * Starts profiling when it is enabled. The client is loaded only then, since it carries a native
 * module, and a failure to load or start it is returned rather than thrown.
 */
export async function startProfilingAsync(
  env: NodeJS.ProcessEnv = process.env,
  loadClientAsync: () => Promise<PyroscopeClient> = loadPyroscopeAsync,
): Promise<ProfilingResult> {
  if (!isProfilingEnabled(env)) {
    return undefined;
  }
  try {
    const config = getProfilingConfig(env);
    const client = await loadClientAsync();
    client.init(config);
    client.start();
    return { profiling: new Profiling(client, config.serverAddress) };
  } catch (error) {
    return { error };
  }
}
