/** A field the user fills in for one service. */
export interface ServiceField {
  key: string;
  label: string;
  placeholder?: string;
  description?: string;
  required: boolean;
  secret?: boolean;
}

/** Builds an Apprise URL for one service from the fields the user fills in. */
export interface ServiceUrlHelper {
  id: string;
  /** The Apprise URL schemes this helper writes. */
  schemes: string[];
  label: string;
  description: string;
  fields: ServiceField[];
  /** Returns the Apprise URL, or an error message for values it cannot use. */
  build(values: Record<string, string>): { url: string } | { error: string };
}

const encode = (value: string) => encodeURIComponent(value.trim());

/** Splits an http or https address into its scheme suffix ("s" or "") and its host and path. */
function splitAddress(
  address: string,
): { secure: boolean; hostAndPath: string } | null {
  const trimmed = address.trim().replace(/\/+$/, "");
  const match = /^(https?):\/\/(.+)$/i.exec(trimmed);
  if (match == null) {
    return null;
  }
  return {
    secure: match[1]!.toLowerCase() === "https",
    hostAndPath: match[2]!,
  };
}

const PHONE_NUMBER = /^\+?[0-9]{6,15}$/;

export const SERVICE_URL_HELPERS: ServiceUrlHelper[] = [
  {
    id: "pushover",
    schemes: ["pover"],
    label: "Pushover",
    description:
      "Your user key is on the Pushover dashboard; create an application there for its API token.",
    fields: [
      { key: "userKey", label: "User key", required: true, secret: true },
      {
        key: "token",
        label: "Application API token",
        required: true,
        secret: true,
      },
    ],
    build: ({ userKey = "", token = "" }) => ({
      url: `pover://${encode(userKey)}@${encode(token)}`,
    }),
  },
  {
    id: "ntfy",
    schemes: ["ntfy", "ntfys"],
    label: "ntfy",
    description:
      "Subscribe to the topic in the ntfy app. Anyone who knows a topic on ntfy.sh can read it, so pick a long, unguessable name or use your own server.",
    fields: [
      {
        key: "topic",
        label: "Topic",
        placeholder: "greenhouse-7f3k2",
        required: true,
      },
      {
        key: "server",
        label: "Server",
        placeholder: "https://ntfy.sh",
        description: "Leave empty for ntfy.sh.",
        required: false,
      },
      {
        key: "token",
        label: "Access token",
        description: "Only for topics that need one.",
        required: false,
        secret: true,
      },
    ],
    build: ({ topic = "", server = "", token = "" }) => {
      const auth = token.trim() === "" ? "" : `${encode(token)}@`;
      if (server.trim() === "") {
        return { url: `ntfys://${auth}ntfy.sh/${encode(topic)}` };
      }
      const address = splitAddress(server);
      if (address == null) {
        return { error: "Server must start with http:// or https://." };
      }
      return {
        url: `ntfy${address.secure ? "s" : ""}://${auth}${address.hostAndPath}/${encode(topic)}`,
      };
    },
  },
  {
    id: "gotify",
    schemes: ["gotify", "gotifys"],
    label: "Gotify",
    description: "Create an application in Gotify and copy its token.",
    fields: [
      {
        key: "server",
        label: "Server",
        placeholder: "https://gotify.example.com",
        required: true,
      },
      {
        key: "token",
        label: "Application token",
        required: true,
        secret: true,
      },
    ],
    build: ({ server = "", token = "" }) => {
      const address = splitAddress(server);
      if (address == null) {
        return { error: "Server must start with http:// or https://." };
      }
      return {
        url: `gotify${address.secure ? "s" : ""}://${address.hostAndPath}/${encode(token)}`,
      };
    },
  },
  {
    id: "telegram",
    schemes: ["tgram"],
    label: "Telegram",
    description:
      "Create a bot with @BotFather for its token, send it a message, then find your chat id.",
    fields: [
      { key: "botToken", label: "Bot token", required: true, secret: true },
      {
        key: "chatId",
        label: "Chat id",
        placeholder: "123456789",
        required: true,
      },
    ],
    build: ({ botToken = "", chatId = "" }) => {
      if (!/^\d+:[\w-]+$/.test(botToken.trim())) {
        return {
          error:
            "A bot token looks like 123456789:AAE…, as @BotFather gives it.",
        };
      }
      return { url: `tgram://${botToken.trim()}/${encode(chatId)}` };
    },
  },
  {
    id: "discord",
    schemes: ["discord"],
    label: "Discord",
    description:
      "In the channel's settings, under Integrations, create a webhook and copy its URL.",
    fields: [
      {
        key: "webhookUrl",
        label: "Webhook URL",
        placeholder: "https://discord.com/api/webhooks/…",
        required: true,
        secret: true,
      },
    ],
    build: ({ webhookUrl = "" }) => {
      const match = /\/api\/webhooks\/(\d+)\/([^/?#\s]+)/.exec(
        webhookUrl.trim(),
      );
      if (match == null) {
        return { error: "Paste the whole webhook URL from Discord." };
      }
      return { url: `discord://${match[1]}/${match[2]}` };
    },
  },
  {
    id: "twilio",
    schemes: ["twilio"],
    label: "Twilio SMS",
    description:
      "From the Twilio console: the account SID and auth token, and a Twilio number to send from. Long messages are shortened to one SMS.",
    fields: [
      { key: "accountSid", label: "Account SID", required: true },
      { key: "authToken", label: "Auth token", required: true, secret: true },
      {
        key: "from",
        label: "From number",
        placeholder: "+15551234567",
        required: true,
      },
      {
        key: "to",
        label: "To number",
        placeholder: "+15557654321",
        required: true,
      },
    ],
    build: ({ accountSid = "", authToken = "", from = "", to = "" }) => {
      if (!PHONE_NUMBER.test(from.trim()) || !PHONE_NUMBER.test(to.trim())) {
        return {
          error: "Phone numbers must be digits, optionally starting with +.",
        };
      }
      const digits = (number: string) => number.trim().replace(/^\+/, "");
      return {
        url: `twilio://${encode(accountSid)}:${encode(authToken)}@${digits(from)}/${digits(to)}`,
      };
    },
  },
  {
    id: "email",
    schemes: ["mailto", "mailtos"],
    label: "Email (SMTP)",
    description:
      "Sends through your mail provider's SMTP server over TLS. Many providers need an app password rather than your account password.",
    fields: [
      {
        key: "smtpHost",
        label: "SMTP server",
        placeholder: "smtp.example.com",
        required: true,
      },
      { key: "port", label: "Port", placeholder: "465", required: false },
      { key: "username", label: "Username", required: true },
      { key: "password", label: "Password", required: true, secret: true },
      {
        key: "from",
        label: "From address",
        placeholder: "sproot@example.com",
        required: true,
      },
      {
        key: "to",
        label: "To address",
        placeholder: "you@example.com",
        required: true,
      },
    ],
    build: ({
      smtpHost = "",
      port = "",
      username = "",
      password = "",
      from = "",
      to = "",
    }) => {
      if (port.trim() !== "" && !/^\d{1,5}$/.test(port.trim())) {
        return { error: "Port must be a number." };
      }
      const host = `${smtpHost.trim()}${port.trim() === "" ? "" : `:${port.trim()}`}`;
      const mode = port.trim() === "465" ? "&mode=ssl" : "";
      return {
        url: `mailtos://${host}?user=${encode(username)}&pass=${encode(password)}&from=${encode(from)}&to=${encode(to)}${mode}`,
      };
    },
  },
  {
    id: "json",
    schemes: ["json", "jsons"],
    label: "JSON webhook",
    description: "Posts the title, body and type as JSON to your own URL.",
    fields: [
      {
        key: "url",
        label: "Webhook URL",
        placeholder: "https://example.com/hooks/sproot",
        required: true,
        secret: true,
      },
    ],
    build: ({ url = "" }) => {
      const address = splitAddress(url);
      if (address == null) {
        return { error: "The URL must start with http:// or https://." };
      }
      return {
        url: `json${address.secure ? "s" : ""}://${address.hostAndPath}`,
      };
    },
  },
  {
    id: "apprise",
    schemes: [],
    label: "Other (Apprise URL)",
    description:
      "Any service Apprise supports, written as an Apprise URL. The Apprise documentation lists each service's format.",
    fields: [
      {
        key: "url",
        label: "Apprise URL",
        placeholder: "service://…",
        required: true,
        secret: true,
      },
    ],
    build: ({ url = "" }) => ({ url: url.trim() }),
  },
];

/** Builds the URL after checking every required field is filled in. */
export function buildServiceUrl(
  helper: ServiceUrlHelper,
  values: Record<string, string>,
): { url: string } | { error: string } {
  const missing = helper.fields.filter(
    (field) => field.required && (values[field.key] ?? "").trim() === "",
  );
  if (missing.length > 0) {
    return {
      error: `Fill in ${missing.map((field) => field.label).join(", ")}.`,
    };
  }
  return helper.build(values);
}

/** The helper that writes URLs with this scheme, or the plain Apprise URL helper for any other. */
export function serviceUrlHelperForScheme(scheme: string): ServiceUrlHelper {
  const lower = scheme.toLowerCase();
  return (
    SERVICE_URL_HELPERS.find((helper) => helper.schemes.includes(lower)) ??
    SERVICE_URL_HELPERS.find((helper) => helper.id === "apprise")!
  );
}
