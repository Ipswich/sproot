import type { IAuthenticationSession } from "@sproot/common/authentication/IUser";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stubApi } from "../../../../test/api";
import { chooseOption, confirmDelete } from "../../../../test/forms";
import { stubLocation } from "../../../../test/location";
import { renderWithProviders } from "../../../../test/render";
import { AUTHENTICATION_OFF, sessionOf } from "../../../../test/sessions";
import UserSettings from "../UserSettings";

const ROBIN = { id: 1, username: "robin", email: null, role: "admin" };
const SAM = {
  id: 2,
  username: "sam",
  email: "sam@example.com",
  role: "viewer",
};

function renderPage(session: IAuthenticationSession = sessionOf("admin")) {
  const location = stubLocation("http://sproot.test/settings/users");
  const responses: Record<string, unknown> = {
    "GET /users": [ROBIN, SAM],
    "POST /users": { ...SAM, id: 3, username: "kim" },
    "PATCH /users/1": ROBIN,
    "PATCH /users/2": SAM,
    "DELETE /users/2": "Deleted",
  };
  const api = stubApi(responses);
  renderWithProviders(<UserSettings />, session);
  return { api, location, responses, user: userEvent.setup() };
}
const button = (name: string) => screen.findByRole("button", { name });
const save = () => button("Save");

afterEach(() => vi.unstubAllGlobals());

describe("UserSettings", () => {
  it("adds a user, a viewer unless another role is chosen", async () => {
    const { api, responses, user } = renderPage();
    await user.click(await button("Add user"));
    await user.type(
      await screen.findByRole("textbox", { name: /Username/ }),
      "kim",
    );
    await user.type(screen.getByLabelText(/^Password/), "potatoes");
    responses["GET /users"] = [ROBIN, SAM, { ...SAM, id: 3, username: "kim" }];
    await user.click(await save());

    expect(await screen.findByText("kim")).toBeInTheDocument();
    expect(api.changes()).toMatchObject([
      {
        method: "POST",
        path: "/users",
        body: {
          username: "kim",
          password: "potatoes",
          email: null,
          role: "viewer",
        },
      },
    ]);
  });

  it("changes a role without sending a password", async () => {
    const { api, location, user } = renderPage();
    await user.click(await button("Edit sam"));
    await screen.findByRole("dialog");
    await chooseOption(user, "Role", "operator");
    await user.click(await save());

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.changes()).toEqual([
      {
        method: "PATCH",
        path: "/users/2",
        body: { username: "sam", email: "sam@example.com", role: "operator" },
      },
    ]);
    expect(location.reload).not.toHaveBeenCalled();
  });

  it("reloads after you change your own account, since your role may have changed", async () => {
    const { location, user } = renderPage();
    await user.click(await button("Edit robin"));
    await user.click(await save());
    await waitFor(() => expect(location.reload).toHaveBeenCalledOnce());
  });

  it("says why a change was refused and keeps the form open", async () => {
    const { api, user } = renderPage();
    api.fail("PATCH /users/1", {
      status: 409,
      details: ["At least one admin is required."],
    });
    await user.click(await button("Edit robin"));
    await user.click(await save());
    const dialog = await screen.findByRole("dialog");
    expect(
      await within(dialog).findByText("At least one admin is required."),
    ).toBeInTheDocument();
  });

  it("deletes a user", async () => {
    const { api, responses, user } = renderPage();
    const edit = await button("Edit sam");
    responses["GET /users"] = [ROBIN];
    await confirmDelete(user, edit.parentElement!);
    await waitFor(() => expect(screen.queryByText("sam")).toBeNull());
    expect(api.changes()).toMatchObject([
      { method: "DELETE", path: "/users/2" },
    ]);
  });

  it("asks the server for no users while authentication is off", async () => {
    const { api } = renderPage(AUTHENTICATION_OFF);
    expect(
      await screen.findByText("Authentication is off"),
    ).toBeInTheDocument();
    expect(api.requests).toEqual([]);
  });
});
