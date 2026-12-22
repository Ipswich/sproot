import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { stubApi } from "../../../../test/api";
import { confirmDelete } from "../../../../test/forms";
import { renderWithProviders } from "../../../../test/render";
import NotificationActionsTable from "../NotificationActionsTable";
import { FROST_ALERT, NOTIFICATION_RESPONSES } from "./notificationActions";

function renderTable(actions = [FROST_ALERT], readOnly = false) {
  const api = stubApi({
    ...NOTIFICATION_RESPONSES,
    "GET /notification-actions": actions,
    "GET /notification-actions/missing-placeholders": [
      { notificationActionId: 1, missingPlaceholders: ["{{output:9}}"] },
    ],
    "DELETE /notification-actions/1": {},
  });
  renderWithProviders(
    <NotificationActionsTable automationId={7} readOnly={readOnly} />,
  );
  return { api, user: userEvent.setup() };
}

describe("NotificationActionsTable", () => {
  it("describes an action and where it goes", async () => {
    renderTable();

    expect(await screen.findByText("Frost risk")).toBeVisible();
    expect(await screen.findByText("In the app and to Phone")).toBeVisible();
    expect(await screen.findByText("Refers to deleted items")).toBeVisible();
  });

  it("says when an action stays in the app", async () => {
    renderTable([{ ...FROST_ALERT, destinationIds: [] }]);
    expect(await screen.findByText("In the app only")).toBeVisible();
  });

  it("says when there are none", async () => {
    renderTable([]);
    expect(await screen.findByText("None")).toBeVisible();
  });

  it("offers no changes when it is read-only", async () => {
    renderTable([FROST_ALERT], true);
    await screen.findByText("Frost risk");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("edits an action in place, and can be cancelled", async () => {
    const { user } = renderTable();
    await user.click(
      await screen.findByRole("button", { name: "Edit Frost risk" }),
    );
    expect(screen.getByRole("textbox", { name: "Subject" })).toHaveValue(
      "Frost risk",
    );

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("textbox", { name: "Subject" })).toBeNull();
  });

  it("deletes an action", async () => {
    const { api, user } = renderTable();
    await screen.findByText("Frost risk");
    await confirmDelete(user, document.body);

    await waitFor(() =>
      expect(api.changes()).toMatchObject([
        { method: "DELETE", path: "/notification-actions/1" },
      ]),
    );
  });

  it("says why when deleting fails", async () => {
    const { api, user } = renderTable();
    api.fail("DELETE /notification-actions/1", {
      status: 500,
      details: ["Refused"],
    });
    await screen.findByText("Frost risk");
    await confirmDelete(user, document.body);

    expect(await screen.findByRole("alert")).toHaveTextContent("Refused");
  });
});
