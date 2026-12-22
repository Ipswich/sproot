const DEFAULT_SESSION_DURATION_MS = 3 * 24 * 60 * 60 * 1000;

export type AuthenticationConfig = {
  enabled: boolean;
  sessionDurationMs: number;
};

/** Reads the settings, and throws on a value it does not recognise rather than leaving authentication off. */
export function readAuthenticationConfig(env: NodeJS.ProcessEnv): AuthenticationConfig {
  const rawDuration = env["SESSION_DURATION_MS"];
  const sessionDurationMs = rawDuration ? Number(rawDuration) : DEFAULT_SESSION_DURATION_MS;
  if (!Number.isSafeInteger(sessionDurationMs) || sessionDurationMs <= 0) {
    throw new Error(`Invalid SESSION_DURATION_MS value: ${rawDuration}`);
  }
  return {
    enabled: readEnabled(env["AUTHENTICATION_ENABLED"]),
    sessionDurationMs,
  };
}

function readEnabled(rawValue: string | undefined): boolean {
  switch (rawValue?.trim().toLowerCase()) {
    case "true":
      return true;
    case "false":
    case "":
    case undefined:
      return false;
    default:
      throw new Error(`Invalid AUTHENTICATION_ENABLED value: ${rawValue}. Use "true" or "false".`);
  }
}
