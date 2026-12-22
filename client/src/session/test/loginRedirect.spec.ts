import { afterEach, describe, expect, it, vi } from "vitest";
import { stubLocation } from "../../test/location";
import { loginUrl, readReturnTo, redirectToLogin } from "../loginRedirect";

const HOME = "http://sproot.test/";

afterEach(() => vi.unstubAllGlobals());

describe("readReturnTo", () => {
  it("returns to the page that asked for the login", () => {
    stubLocation(`${HOME}login`);
    const search = loginUrl("/journals/3?tag=1#top").replace("/login", "");
    expect(readReturnTo(search)).toBe(`${HOME}journals/3?tag=1#top`);
  });

  it.each([
    ["nothing", ""],
    ["another site", "?returnTo=https://evil.example/"],
    ["another site without a protocol", "?returnTo=//evil.example/"],
    ["another site with backslashes", "?returnTo=/\\\\evil.example"],
    ["a script", "?returnTo=javascript:alert(1)"],
    ["something that is no address", "?returnTo=http://"],
  ])("opens the home page for %s", (_name, search) => {
    stubLocation(`${HOME}login`);
    expect(readReturnTo(search)).toBe(HOME);
  });
});

describe("redirectToLogin", () => {
  it("opens the login page, which returns to this one", () => {
    const { assign } = stubLocation(`${HOME}automations`);
    redirectToLogin();
    expect(assign.mock.calls).toEqual([["/login?returnTo=%2Fautomations"]]);
  });

  it("stays on the login page, so a failed login does not reload it", () => {
    const { assign } = stubLocation(`${HOME}login`);
    redirectToLogin();
    expect(assign).not.toHaveBeenCalled();
  });
});
