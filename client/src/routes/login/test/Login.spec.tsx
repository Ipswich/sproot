import { MantineProvider } from "@mantine/core";
import type { AuthenticationSession } from "@sproot/common/api/v2/Schemas";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stubApi } from "../../../test/api";
import { stubLocation } from "../../../test/location";
import { loginLoader } from "../../utility/Loaders";
import Login from "../Login";

const LOGIN = "POST /authenticate/login";

async function renderLogin(passwordOnly = false) {
  const location = stubLocation("http://sproot.test/login?returnTo=/journals");
  const session: AuthenticationSession = {
    authenticationEnabled: true,
    user: null,
    passwordOnly,
    timeZone: null,
  };
  const responses: Record<string, unknown> = {
    "GET /authenticate/session": session,
    [LOGIN]: {},
  };
  const api = stubApi(responses);
  const router = createMemoryRouter([
    { path: "/", element: <Login />, loader: loginLoader },
  ]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MantineProvider env="test">
        <RouterProvider router={router} />
      </MantineProvider>
    </QueryClientProvider>,
  );
  await screen.findByLabelText(/^Password/);
  return { api, location, responses, session, user: userEvent.setup() };
}
const username = () => screen.queryByRole("textbox", { name: /Username/ });
const submit = () => screen.getByRole("button", { name: "Log in" });

afterEach(() => vi.unstubAllGlobals());

describe("Login", () => {
  it("logs in and returns to the page that asked for it", async () => {
    const { api, location, user } = await renderLogin();
    await user.type(username()!, "robin");
    await user.type(screen.getByLabelText(/^Password/), "tomatoes");
    await user.click(submit());

    await waitFor(() =>
      expect(location.assign.mock.calls).toEqual([
        ["http://sproot.test/journals"],
      ]),
    );
    expect(api.changes()).toMatchObject([
      { body: { username: "robin", password: "tomatoes" } },
    ]);
  });

  it("asks for only a password while there is one user", async () => {
    const { api, user } = await renderLogin(true);
    expect(username()).toBeNull();
    await user.type(screen.getByLabelText(/^Password/), "tomatoes{Enter}");
    await waitFor(() =>
      expect(api.changes()).toMatchObject([{ body: { password: "tomatoes" } }]),
    );
  });

  it("says why it was refused, and asks for a username once there are more users", async () => {
    const { api, location, responses, session, user } = await renderLogin(true);
    api.fail(LOGIN, { status: 400, details: ["Missing username"] });
    responses["GET /authenticate/session"] = {
      ...session,
      passwordOnly: false,
    };
    await user.type(screen.getByLabelText(/^Password/), "tomatoes{Enter}");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Missing username",
    );
    await waitFor(() => expect(username()).toBeInTheDocument());
    expect(location.assign).not.toHaveBeenCalled();
    expect(submit()).toBeEnabled();
  });
});
