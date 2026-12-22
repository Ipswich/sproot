import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { expect } from "vitest";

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

/** Clicks a `ConfirmDeleteButton` in this element twice, waiting out the cooldown between the clicks. */
export async function confirmDelete(user: UserEvent, element: HTMLElement) {
  const { findByRole, getByRole } = within(element);
  await user.click(getByRole("button", { name: "Delete" }));
  const confirm = await findByRole("button", {
    name: /^(Confirm|Delete camera and its images)/,
  });
  await waitFor(() => expect(confirm).toBeEnabled(), { timeout: 3000 });
  await user.click(confirm);
}
