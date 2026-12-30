import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link } from "react-router-dom";
import { beforeEach, expect, it } from "vitest";
import { stubApi } from "../../../test/api";
import { renderWithProviders } from "../../../test/render";
import { getNavbarItems } from "../../Pages";
import HeaderContents from "../HeaderContents";

const PATHS = [
  "/automations",
  "/settings/sensors",
  "/journals",
  "/journals/3",
  "/unknown",
];

beforeEach(() => {
  stubApi({
    "GET /notification-actions/active": { lastRunAt: 0, notifications: [] },
  });
});

const title = () => screen.getByRole("heading", { level: 1 }).textContent;

it("shows the title of the current page", async () => {
  const user = userEvent.setup();
  renderWithProviders(
    <>
      <HeaderContents
        navbarToggle={() => {}}
        navbarOpened={false}
        navbarItems={getNavbarItems([], [], [], false)}
      />
      {PATHS.map((path) => (
        <Link key={path} to={path}>
          {path}
        </Link>
      ))}
    </>,
  );
  expect(title()).toBe("");

  const goTo = async (path: string, expected: string) => {
    await user.click(screen.getByRole("link", { name: path }));
    await waitFor(() => expect(title()).toBe(expected));
  };
  await goTo("/automations", "Automations");
  await goTo("/settings/sensors", "Sensor Settings");
  await goTo("/journals/3", "Journals");
  await goTo("/unknown", "");
  await goTo("/journals", "Journals");
  await goTo("/journals/3", "Journals");
});
