import { describe, expect, it } from "vitest";
import {
  buildServiceUrl,
  SERVICE_URL_HELPERS,
  serviceUrlHelperForScheme,
} from "../serviceUrlHelpers";

function build(id: string, values: Record<string, string>) {
  const helper = SERVICE_URL_HELPERS.find((candidate) => candidate.id === id);
  if (!helper) {
    throw new Error(`No helper named ${id}`);
  }
  return buildServiceUrl(helper, values);
}

const TWILIO = {
  accountSid: "AC1",
  authToken: "secret",
  from: "+15551234567",
  to: "15557654321",
};
const EMAIL = {
  smtpHost: "smtp.example.com",
  username: "me@example.com",
  password: "p&ss",
  from: "sproot@example.com",
  to: "you@example.com",
};
const EMAIL_QUERY =
  "user=me%40example.com&pass=p%26ss&from=sproot%40example.com&to=you%40example.com";

describe("serviceUrlHelpers.ts", () => {
  it.each<[string, Record<string, string>, string]>([
    ["pushover", { userKey: "u/1", token: " t " }, "pover://u%2F1@t"],
    ["ntfy", { topic: "my topic" }, "ntfys://ntfy.sh/my%20topic"],
    [
      "ntfy",
      { topic: "plants", server: "http://ntfy.lan:8080/", token: "tk" },
      "ntfy://tk@ntfy.lan:8080/plants",
    ],
    [
      "gotify",
      { server: "https://gotify.example.com/", token: "abc" },
      "gotifys://gotify.example.com/abc",
    ],
    [
      "telegram",
      { botToken: "123:AA-e_1", chatId: "-100" },
      "tgram://123:AA-e_1/-100",
    ],
    [
      "discord",
      { webhookUrl: "https://discord.com/api/webhooks/42/tok-en?wait=true" },
      "discord://42/tok-en",
    ],
    ["twilio", TWILIO, "twilio://AC1:secret@15551234567/15557654321"],
    ["email", EMAIL, `mailtos://smtp.example.com?${EMAIL_QUERY}`],
    [
      "email",
      { ...EMAIL, port: "465" },
      `mailtos://smtp.example.com:465?${EMAIL_QUERY}&mode=ssl`,
    ],
    ["json", { url: "http://hooks.lan/sproot" }, "json://hooks.lan/sproot"],
    ["apprise", { url: " slack://a/b/c " }, "slack://a/b/c"],
  ])("builds a %s URL from %j", (id, values, url) => {
    expect(build(id, values)).toEqual({ url });
  });

  it.each<[string, Record<string, string>, string]>([
    ["ntfy", { topic: "plants", server: "ntfy.lan" }, "http://"],
    ["gotify", { server: "gotify.lan", token: "abc" }, "http://"],
    ["telegram", { botToken: "nope", chatId: "1" }, "bot token"],
    ["discord", { webhookUrl: "https://discord.com/" }, "whole webhook URL"],
    ["twilio", { ...TWILIO, to: "call me" }, "Phone numbers"],
    ["email", { ...EMAIL, port: "smtp" }, "Port must be a number"],
    ["json", { url: "hooks.lan" }, "http://"],
  ])("rejects unusable %s values %j", (id, values, message) => {
    expect(build(id, values)).toEqual({
      error: expect.stringContaining(message),
    });
  });

  it("names every required field that is blank", () => {
    expect(build("pushover", { userKey: "  " })).toEqual({
      error: "Fill in User key, Application API token.",
    });
  });

  it("finds the helper for a scheme, ignoring case", () => {
    expect(serviceUrlHelperForScheme("NTFYS").id).toBe("ntfy");
  });

  it("uses the plain Apprise helper for any other scheme", () => {
    expect(serviceUrlHelperForScheme("slack").id).toBe("apprise");
  });
});
