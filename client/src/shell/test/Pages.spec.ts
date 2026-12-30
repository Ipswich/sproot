import type { IOutputBase } from "@sproot/common/outputs/IOutputBase";
import { describe, expect, it } from "vitest";
import { testOutput } from "../../test/outputs";
import { getNavbarItems } from "../Pages";

const power = {
  watts: null,
  volts: null,
  amps: null,
  isPartial: false,
  logTime: null,
};

const outputPages = (...outputs: IOutputBase[]) =>
  Object.values(getNavbarItems([], outputs, [], false))
    .filter(({ navLinkText }) => navLinkText.startsWith("Output"))
    .map(({ navLinkText, href, links }) => ({
      navLinkText,
      href,
      links: links?.map((link) => [link.navLinkText, link.href]),
    }));

describe("output pages", () => {
  const fan = testOutput({ id: 1, name: "Fan" });

  it("are left out without outputs", () => {
    expect(outputPages()).toEqual([]);
  });

  it("are only the states when no output has a meter", () => {
    expect(outputPages(fan)).toEqual([
      { navLinkText: "Output States", href: "/output-states" },
    ]);
  });

  it("are grouped when an output has a meter", () => {
    expect(
      outputPages(fan, testOutput({ id: 2, name: "Pump", power })),
    ).toEqual([
      {
        navLinkText: "Outputs",
        links: [
          ["States", "/output-states"],
          ["Power", "/output-power"],
        ],
      },
    ]);
  });
});
