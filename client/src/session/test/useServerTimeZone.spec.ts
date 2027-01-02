import { expect, it } from "vitest";
import { toUsableTimeZone } from "../useServerTimeZone";

const DEVICE = Intl.DateTimeFormat().resolvedOptions().timeZone;

it.each([
  ["Pacific/Auckland", "Pacific/Auckland"],
  ["Mars/Olympus", DEVICE],
  [null, DEVICE],
])("uses %s as %s", (timeZone, expected) => {
  expect(toUsableTimeZone(timeZone)).toBe(expected);
});
