const DEFAULT_SESSION_DURATION_MS = 3 * 24 * 60 * 60 * 1000;

export type AuthenticationConfig = {
  enabled: boolean;
  sessionDurationMs: number;
};

export function readAuthenticationConfig(env: NodeJS.ProcessEnv): AuthenticationConfig {
  const rawDuration = env["SESSION_DURATION_MS"];
  const sessionDurationMs = rawDuration ? Number(rawDuration) : DEFAULT_SESSION_DURATION_MS;
  if (!Number.isSafeInteger(sessionDurationMs) || sessionDurationMs <= 0) {
    throw new Error(`Invalid SESSION_DURATION_MS value: ${rawDuration}`);
  }
  return {
    enabled: env["AUTHENTICATION_ENABLED"]?.toLowerCase() === "true",
    sessionDurationMs,
  };
}
