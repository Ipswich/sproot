import type { INotificationDestination } from "@sproot/common/notifications/INotificationDestination";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stubApi } from "../../../../test/api";
import { chooseOption, setNumber } from "../../../../test/forms";
import { renderWithProviders } from "../../../../test/render";
import DestinationsPanel from "../DestinationsPanel";

const PHONE: INotificationDestination = {
  id: 1,
  name: "Phone",
  scheme: "ntfys",
  maskedUrl: "ntfys://ntfy.sh/****",
  minSeverity: "warning",
  maxPerHour: 10,
  maxBodyLength: null,
  enabled: true,
  status: "ok",
};

function renderPanel(destination = PHONE) {
  const responses: Record<string, unknown> = {
    "GET /notification-destinations": [destination],
    "POST /notification-destinations": { ...PHONE, id: 2 },
    "PATCH /notification-destinations/1": PHONE,
  };
  const api = stubApi(responses);
  renderWithProviders(<DestinationsPanel deliveryEnabled />);
  return { api, responses, user: userEvent.setup() };
}

const openDialog = async (
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) => {
  await user.click(await screen.findByRole("button", { name }));
  await screen.findByRole("dialog");
};
const button = (name: string) => screen.getByRole("button", { name });
const field = (name: string | RegExp) => screen.getByRole("textbox", { name });
const expectClosed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

afterEach(() => vi.unstubAllGlobals());

describe("DestinationsPanel", () => {
  it("adds a destination and lists it", async () => {
    const { api, responses, user } = renderPanel();
    await openDialog(user, "Add destination");
    await user.type(field("Name"), " Chat ");
    await chooseOption(user, "Service", "ntfy");
    await user.type(field(/^Topic/), "greenhouse");
    await chooseOption(user, "Minimum severity", "Failure");
    setNumber("Longest message", "200");
    responses["GET /notification-destinations"] = [
      PHONE,
      { ...PHONE, id: 2, name: "Chat" },
    ];
    await user.click(button("Save"));

    expect(await screen.findByText("Chat")).toBeInTheDocument();
    await expectClosed();
    expect(api.changes()).toEqual([
      {
        method: "POST",
        path: "/notification-destinations",
        body: {
          name: "Chat",
          appriseUrl: "ntfys://ntfy.sh/greenhouse",
          minSeverity: "failure",
          maxPerHour: 20,
          maxBodyLength: 200,
          enabled: true,
        },
      },
    ]);
  });

  it("says what is missing instead of saving", async () => {
    const { api, user } = renderPanel();
    await openDialog(user, "Add destination");
    await chooseOption(user, "Service", "ntfy");
    await user.click(button("Save"));

    expect(
      screen.getByText("Give the destination a name. Fill in Topic."),
    ).toBeInTheDocument();
    expect(api.changes()).toEqual([]);
  });

  it("keeps the saved address unless it is replaced", async () => {
    const { api, user } = renderPanel();
    await openDialog(user, "Edit Phone");
    await user.clear(field("Name"));
    await user.type(field("Name"), "Tablet");
    await user.click(button("Save"));

    await expectClosed();
    expect(api.changes()).toEqual([
      {
        method: "PATCH",
        path: "/notification-destinations/1",
        body: {
          name: "Tablet",
          minSeverity: "warning",
          maxPerHour: 10,
          maxBodyLength: null,
          enabled: true,
        },
      },
    ]);
  });

  it("replaces the address", async () => {
    const { api, user } = renderPanel();
    await openDialog(user, "Edit Phone");
    await user.click(screen.getByRole("switch", { name: "Replace" }));
    await user.type(field(/^Topic/), "basil");
    await user.click(button("Save"));

    await expectClosed();
    expect(api.changes()[0]?.body).toMatchObject({
      appriseUrl: "ntfys://ntfy.sh/basil",
    });
  });

  it("needs a new address when the saved one cannot be read", async () => {
    const { api, user } = renderPanel({ ...PHONE, status: "needs_reentry" });
    await openDialog(user, "Edit Phone");
    await user.click(button("Save"));

    expect(screen.getByText("Fill in Topic.")).toBeInTheDocument();
    expect(api.changes()).toEqual([]);
  });

  it("says why saving was refused and keeps the form open", async () => {
    const { api, user } = renderPanel();
    api.fail("PATCH /notification-destinations/1", {
      status: 409,
      details: ["That name is taken."],
    });
    await openDialog(user, "Edit Phone");
    await user.click(button("Save"));

    expect(await screen.findByText("That name is taken.")).toBeInTheDocument();
    expect(field("Name")).toHaveValue("Phone");
  });

  it("changes nothing when it is cancelled", async () => {
    const { api, user } = renderPanel();
    await openDialog(user, "Edit Phone");
    await user.type(field("Name"), " 2");
    await user.click(button("Cancel"));

    await expectClosed();
    expect(api.changes()).toEqual([]);
  });
});
