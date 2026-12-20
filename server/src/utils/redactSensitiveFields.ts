const SENSITIVE_FIELD_NAME =
  /password|passphrase|secret|token|credential|^key$|api_?key|apprise_?url|heartbeat_?url/i;

export const REDACTED = "[redacted]";

/** Copies a value, replacing every field whose name marks it as a password, token or key. */
export function redactSensitiveFields(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redactSensitiveFields);
  }
  if (value === null || typeof value !== "object") {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([name, field]) => [
      name,
      SENSITIVE_FIELD_NAME.test(name) ? REDACTED : redactSensitiveFields(field),
    ]),
  );
}
