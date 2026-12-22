import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stubApi } from "../../../test/api";
import { stubLocation } from "../../../test/location";
import { renderWithProviders } from "../../../test/render";
import { AUTHENTICATION_OFF, sessionOf } from "../../../test/sessions";
import AccountMenu from "../AccountMenu";

async function openMenu(item: string) {
  const location = stubLocation("http://sproot.test/journals");
  const api = stubApi({
    "POST /authenticate/logout": {},
    "PUT /users/me/password": "Password changed.",
  });
  const user = userEvent.setup();
  renderWithProviders(<AccountMenu />, sessionOf("viewer"));
  await user.click(screen.getByRole("button", { name: "Account: robin" }));
  expect(await screen.findByText("robin (viewer)")).toBeInTheDocument();
  const click = async () =>
    user.click(await screen.findByRole("menuitem", { name: item }));
  return { api, click, location, user };
}

afterEach(() => vi.unstubAllGlobals());

describe("AccountMenu", () => {
  it("is not there while authentication is off", () => {
    renderWithProviders(<AccountMenu />, AUTHENTICATION_OFF);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("logs out and opens the login page", async () => {
    const { api, click, location } = await openMenu("Log out");
    await click();
    await waitFor(() =>
      expect(location.assign.mock.calls).toEqual([["/login"]]),
    );
    expect(api.changes()).toMatchObject([{ path: "/authenticate/logout" }]);
  });

  it("says so when logging out failed, since the session is still open", async () => {
    const { api, click, location } = await openMenu("Log out");
    api.fail("POST /authenticate/logout", {
      status: 503,
      details: ["Database error."],
    });
    await click();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Database error.",
    );
    expect(location.assign).not.toHaveBeenCalled();
  });

  it("changes the password once the new one is repeated correctly", async () => {
    const { api, click, user } = await openMenu("Change password");
    await click();
    const submit = await screen.findByRole("button", {
      name: "Change password",
    });
    await user.type(screen.getByLabelText(/^Current password/), "tomatoes");
    await user.type(screen.getByLabelText(/^New password/), "potatoes");
    await user.type(screen.getByLabelText(/^Repeat new password/), "potatoe");
    expect(
      screen.getByText("The passwords are different."),
    ).toBeInTheDocument();
    expect(submit).toBeDisabled();
    await user.type(screen.getByLabelText(/^Repeat new password/), "s");
    await user.click(submit);

    expect(await screen.findByText("Password changed")).toBeInTheDocument();
    expect(api.changes()).toMatchObject([
      { body: { currentPassword: "tomatoes", newPassword: "potatoes" } },
    ]);
  });
});
