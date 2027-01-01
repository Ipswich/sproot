import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { expect, type Mock, vi } from "vitest";
import { stubApi } from "../../../../../test/api";
import { renderWithProviders } from "../../../../../test/render";

export const AUTOMATION_ID = 7;

interface ConditionFormProps {
  automationId: number;
  groupType: "allOf";
  toggleAddNewCondition: () => void;
}

/** Renders a condition form with its API stubbed, and returns what a test needs to fill it in and check the result. */
export function renderConditionForm(
  type: string,
  renderForm: (props: ConditionFormProps) => ReactElement,
  settings: Record<string, string> = {},
) {
  const path = `/automations/${AUTOMATION_ID}/conditions/${type}`;
  const api = stubApi({
    [`GET /automations/${AUTOMATION_ID}/conditions`]: {},
    "GET /settings": settings,
    [`POST ${path}`]: {},
  });
  const closeForm: Mock<() => void> = vi.fn();
  const user = userEvent.setup();

  renderWithProviders(
    renderForm({
      automationId: AUTOMATION_ID,
      groupType: "allOf",
      toggleAddNewCondition: closeForm,
    }),
  );

  const save = () =>
    user.click(screen.getByRole("button", { name: "Save Condition" }));

  return {
    user,
    closeForm,
    save,
    /** Saves without leaving the field first, so a number keeps the extra zeros that were typed. */
    saveWithEnter: (label: string) =>
      user.type(screen.getByRole("textbox", { name: label }), "{Enter}"),
    changes: api.changes,
    /** Saves the form and checks that it sent this condition, then closed. */
    async expectSaved(condition: Record<string, unknown>, submit = save) {
      await submit();
      await waitFor(() => expect(closeForm).toHaveBeenCalledTimes(1));
      expect(api.changes()).toEqual([
        { method: "POST", path, body: { groupType: "allOf", ...condition } },
      ]);
    },
    /** Saves the form while the server refuses it, and checks that the form stays open and says why. */
    async expectFailureShown() {
      api.fail(`POST ${path}`, { status: 400, details: ["Refused by test"] });
      await save();
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Refused by test",
      );
      expect(closeForm).not.toHaveBeenCalled();
    },
  };
}
