/** Schemes Apprise sends as SMS, where a message over 160 characters costs more than one. */
const SMS_SCHEMES = new Set([
  "bulksms",
  "bulkvs",
  "burstsms",
  "clicksend",
  "d7sms",
  "kavenegar",
  "messagebird",
  "msg91",
  "plivo",
  "seven",
  "sinch",
  "smseagle",
  "smsmgr",
  "sns",
  "twilio",
  "voipms",
  "vonage",
]);

const DEFAULT_MAX_BODY_LENGTH = 4000;
export const MAX_TITLE_LENGTH = 250;

/** The longest body a destination is sent: its own limit, or a default by scheme. */
export function maxBodyLengthFor(scheme: string, maxBodyLength: number | null): number {
  if (maxBodyLength != null) {
    return maxBodyLength;
  }
  if (SMS_SCHEMES.has(scheme.toLowerCase())) {
    return 160;
  }
  if (scheme.toLowerCase() === "pover" || scheme.toLowerCase() === "pushover") {
    return 1024;
  }
  return DEFAULT_MAX_BODY_LENGTH;
}

/** Shortens text longer than `maxLength`, ending it with an ellipsis. */
export function truncate(text: string, maxLength: number): string {
  const characters = Array.from(text);
  if (characters.length <= maxLength) {
    return text;
  }
  return `${characters.slice(0, maxLength - 1).join("")}…`;
}
