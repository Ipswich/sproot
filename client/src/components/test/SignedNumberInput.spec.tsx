import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import SignedNumberInput from "../SignedNumberInput";

function Harness() {
  const [value, setValue] = useState<number | string>("");
  return <SignedNumberInput label="Offset" value={value} onChange={setValue} />;
}

describe("SignedNumberInput", () => {
  afterEach(() => vi.restoreAllMocks());

  it("asks an iPhone for a keyboard with a minus key, also after typing", async () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("iPhone");
    renderWithProviders(<Harness />);
    const input = screen.getByLabelText("Offset");
    expect(input).toHaveAttribute("inputmode", "text");
    await userEvent.type(input, "-30");
    expect(input).toHaveValue("-30");
    expect(input).toHaveAttribute("inputmode", "text");
  });

  it("asks other devices for the number keyboard", () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux armv81");
    renderWithProviders(<Harness />);
    expect(screen.getByLabelText("Offset")).toHaveAttribute(
      "inputmode",
      "decimal",
    );
  });
});
