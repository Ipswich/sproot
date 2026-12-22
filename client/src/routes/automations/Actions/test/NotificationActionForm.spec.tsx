import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { SDBNotificationAction } from "@sproot/common/database/SDBNotificationAction";
import { describe, expect, it, vi } from "vitest";
import { stubApi } from "../../../../test/api";
import { chooseOption, setNumber } from "../../../../test/forms";
import { renderWithProviders } from "../../../../test/render";
import NotificationActionForm from "../NotificationActionForm";
import { FROST_ALERT, NOTIFICATION_RESPONSES } from "./notificationActions";

function renderForm(action?: SDBNotificationAction, responses = {}) {
  const api = stubApi({
    ...NOTIFICATION_RESPONSES,
    "POST /notification-actions": FROST_ALERT,
    "PATCH /notification-actions/1": FROST_ALERT,
    ...responses,
  });
  const onSaved = vi.fn();
  renderWithProviders(
    <NotificationActionForm
      automationId={7}
      {...(action ? { action } : {})}
      onSaved={onSaved}
    />,
  );
  const user = userEvent.setup();
  return {
    api,
    user,
    onSaved,
    save: () => user.click(screen.getByRole("button", { name: /^Save/ })),
    /** The saves, leaving out the previews that the form also posts. */
    saves: () => api.changes().filter(({ path }) => !path.endsWith("/render")),
  };
}

const field = (name: string) =>
  screen.getByRole<HTMLTextAreaElement>("textbox", { name });

function write(name: string, text: string) {
  fireEvent.focus(field(name));
  fireEvent.change(field(name), { target: { value: text } });
  fireEvent.select(field(name));
}

async function insertValue(
  user: ReturnType<typeof userEvent.setup>,
  search: string,
) {
  await user.click(screen.getByRole("button", { name: "Insert value" }));
  await screen.findByText("Bench temperature");
  await user.type(screen.getByPlaceholderText("Search"), `${search}{Enter}`);
}

describe("NotificationActionForm", () => {
  it("adds an action with trimmed text and the default timing", async () => {
    const { save, saves, onSaved } = renderForm();
    write("Subject", " Frost ");
    write("Message", " Close the vents ");
    await save();

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(saves()).toEqual([
      {
        method: "POST",
        path: "/notification-actions",
        body: {
          automationId: 7,
          subject: "Frost",
          content: "Close the vents",
          resolveContent: null,
          severity: "warning",
          notifyOnResolve: true,
          triggerDelaySeconds: 0,
          resolveDelaySeconds: 60,
          cooldownSeconds: 300,
          renotifySeconds: null,
          destinationIds: [],
        },
      },
    ]);
  });

  it("requires a subject and a message", async () => {
    const { save, saves } = renderForm();
    write("Subject", "Frost");
    write("Message", "   ");
    await save();

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Write a subject and a message.",
    );
    expect(saves()).toEqual([]);
  });

  it("saves changes to an existing action", async () => {
    const { user, save, saves, onSaved } = renderForm(FROST_ALERT);
    await chooseOption(user, "Severity", /info/i);
    setNumber("Wait before notifying", "30");
    await user.click(
      screen.getByRole("switch", { name: "Remind while it stays active" }),
    );
    await save();

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    const { id: _id, automationId: _automationId, ...settings } = FROST_ALERT;
    expect(saves()).toEqual([
      {
        method: "PATCH",
        path: "/notification-actions/1",
        body: {
          ...settings,
          severity: "info",
          triggerDelaySeconds: 30,
          renotifySeconds: 3600,
        },
      },
    ]);
  });

  it("shows why when saving fails", async () => {
    const { api, save, onSaved } = renderForm(FROST_ALERT);
    api.fail("PATCH /notification-actions/1", {
      status: 400,
      details: ["Refused"],
    });
    await save();

    expect(await screen.findByRole("alert")).toHaveTextContent("Refused");
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("inserts a value where the cursor is", async () => {
    const { user } = renderForm();
    write("Message", "It is now.");
    field("Message").setSelectionRange(6, 6);
    fireEvent.select(field("Message"));
    await insertValue(user, "bench");

    expect(field("Message")).toHaveValue("It is {{sensor:1.temperature}}now.");
  });

  it("inserts a value into the field used last", async () => {
    const { user } = renderForm();
    write("Message", "Close the vents");
    write("Subject", "Frost ");
    await insertValue(user, "how long");

    expect(field("Subject")).toHaveValue("Frost {{duration}}");
    expect(field("Message")).toHaveValue("Close the vents");
  });

  it("does not bring back a resolve message that was turned off", async () => {
    const { user } = renderForm();
    const separate = screen.getByRole("checkbox", {
      name: "Write a separate message for when it resolves",
    });
    await user.click(separate);
    write("Resolve message", "All clear");
    await user.click(separate);
    await insertValue(user, "bench");

    expect(separate).not.toBeChecked();
    expect(field("Message")).toHaveValue("{{sensor:1.temperature}}");
  });

  it("previews the message and names what it cannot fill in", async () => {
    renderForm(FROST_ALERT, {
      "POST /notification-actions/render": {
        title: "Frost risk",
        body: "Rendered body",
        missingPlaceholders: ["{{sensor:9.temperature}}"],
      },
    });

    expect(await screen.findByText("Rendered body")).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "{{sensor:9.temperature}}",
    );
  });

  it("says when nothing is sent to destinations", async () => {
    renderForm(undefined, { "GET /notification-status": { enabled: false } });
    expect(await screen.findByText(/^Outbound delivery is off/)).toBeVisible();
  });
});
