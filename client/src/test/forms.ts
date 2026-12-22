import { fireEvent, screen } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";

/** Opens a Mantine `Select` and picks one of its options. */
export async function chooseOption(
  user: UserEvent,
  label: string,
  option: string | RegExp,
) {
  await user.click(screen.getByRole("combobox", { name: label }));
  await user.click(await screen.findByRole("option", { name: option }));
}

/**
 * Fills in a Mantine `NumberInput` in one change. The input moves the cursor on a timer as it formats, which puts
 * digits typed one at a time in an unpredictable order.
 */
export function setNumber(label: string, value: string) {
  fireEvent.change(screen.getByRole("textbox", { name: label }), {
    target: { value },
  });
}
