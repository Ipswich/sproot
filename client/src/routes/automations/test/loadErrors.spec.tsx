import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { stubApi } from "../../../test/api";
import { renderWithProviders } from "../../../test/render";
import NotificationActionsTable from "../Actions/NotificationActionsTable";
import OutputActionsTable from "../Actions/OutputActionsTable";
import Automations from "../Automations";
import ConditionsTable from "../Conditions/ConditionsTable";

let api: ReturnType<typeof stubApi>;
beforeEach(() => {
  api = stubApi({ "GET /outputs": {}, "GET /settings": {} });
});

describe("a list that cannot be loaded says why", () => {
  it.each([
    ["automations", "/automations", <Automations />],
    [
      "conditions",
      "/automations/7/conditions",
      <ConditionsTable automationId={7} />,
    ],
    [
      "output actions",
      "/output-actions",
      <OutputActionsTable automationId={7} outputs={[]} />,
    ],
    [
      "notification actions",
      "/notification-actions",
      <NotificationActionsTable automationId={7} />,
    ],
  ])("%s", async (_name, path, element) => {
    api.fail(`GET ${path}`, {
      status: 503,
      details: ["The database is away"],
    });
    renderWithProviders(element);
    expect(await screen.findByText("The database is away")).toBeVisible();
    expect(screen.queryByText("None")).toBeNull();
  });
});
