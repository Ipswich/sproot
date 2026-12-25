import type { UserRole } from "@sproot/common/authentication/UserRole";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Automations from "../../routes/automations/Automations";
import {
  renderJournalPages,
  stubJournals,
} from "../../routes/journals/test/journalFixtures";
import OutputStates from "../../routes/output-states/OutputStates";
import NotificationSettings from "../../routes/settings/notifications/NotificationSettings";
import OutputSettings from "../../routes/settings/outputs/OutputSettings";
import SensorSettings from "../../routes/settings/sensors/SensorSettings";
import SubcontrollerSettings from "../../routes/settings/subcontrollers/SubcontrollerSettings";
import SystemSettings from "../../routes/settings/system/SystemSettings";
import UserSettings from "../../routes/settings/users/UserSettings";
import { getNavbarItems } from "../../shell/Pages";
import { stubApi } from "../../test/api";
import { testOutput } from "../../test/outputs";
import { renderWithProviders } from "../../test/render";
import { sessionOf } from "../../test/sessions";

vi.mock("../../routes/output-states/components/StatesChartContainer", () => ({
  default: () => null,
}));
vi.mock("../../routes/settings/system/LogStreamWithTerminal", () => ({
  default: () => "Live logs",
}));

const OUTPUTS = { 1: testOutput({ id: 1, name: "Pump" }) };
const button = (name: string | RegExp) =>
  screen.queryByRole("button", { name });

beforeEach(() => {
  stubApi({
    "GET /automations": [
      { id: 1, name: "Water", operator: "or", enabled: true, triggered: false },
    ],
    "GET /outputs": OUTPUTS,
    "GET /sensors": { 1: { id: 1, name: "Bench" } },
    "GET /subcontrollers": {
      recognized: [{ id: 1, name: "Greenhouse", hostName: "sproot-a.local" }],
      unrecognized: [],
    },
    "GET /device-zones": [],
    "GET /notification-status": {
      enabled: true,
      reachable: true,
      recentFailures: [],
    },
    "GET /notification-destinations": [
      {
        id: 1,
        name: "Phone",
        enabled: true,
        status: "ok",
        minimumSeverity: "info",
      },
    ],
    "GET /notification-deliveries": [],
    "GET /settings": {},
    "GET /ping": {},
    "GET /users": [],
  });
});

/** Each page, some text that everyone sees on it, and the buttons that need the role. */
const PAGES: [string, ReactElement, string, UserRole, string[]][] = [
  [
    "automations",
    <Automations />,
    "Water",
    "operator",
    ["Add Automation", "Edit Water"],
  ],
  [
    "output settings",
    <OutputSettings />,
    "Pump",
    "admin",
    ["Add Output", "Manage Zones", "Edit Pump"],
  ],
  [
    "sensor settings",
    <SensorSettings />,
    "Bench",
    "admin",
    ["Add Sensor", "Manage Zones", "Edit Bench"],
  ],
  [
    "subcontroller settings",
    <SubcontrollerSettings />,
    "Greenhouse",
    "admin",
    ["Set up ESP32", "Edit Greenhouse"],
  ],
  [
    "notification settings",
    <NotificationSettings />,
    "Phone",
    "admin",
    ["Edit Phone"],
  ],
  [
    "system settings",
    <SystemSettings />,
    "Status",
    "admin",
    ["Backups", "Application Settings", "Restart"],
  ],
];
const BELOW: Record<UserRole, UserRole> = {
  admin: "operator",
  operator: "viewer",
  viewer: "viewer",
};

describe("controls that need a role", () => {
  describe.each(PAGES)("on %s", (_name, page, text, role, buttons) => {
    it(`are there for the ${role} role`, async () => {
      renderWithProviders(page, sessionOf(role));
      await screen.findAllByText(text);
      for (const name of buttons) {
        expect(button(name)).toBeInTheDocument();
      }
    });

    it(`are hidden from the ${BELOW[role]} role`, async () => {
      renderWithProviders(page, sessionOf(BELOW[role]));
      await screen.findAllByText(text);
      for (const name of buttons) {
        expect(button(name)).toBeNull();
      }
    });
  });

  it.each<[UserRole, boolean]>([
    ["viewer", false],
    ["operator", true],
  ])("let a %s control outputs: %s", async (role, allowed) => {
    const user = userEvent.setup();
    renderWithProviders(<OutputStates />, sessionOf(role));
    await user.click(
      await screen.findByRole("button", { name: "Control Pump" }),
    );
    const controls = [
      await screen.findByRole("switch", { name: "Power" }),
      screen.getByRole("radio", { name: "Automatic" }),
    ];
    for (const control of controls) {
      expect(control.matches(":disabled")).toBe(!allowed);
    }
  });

  it.each<[UserRole, boolean]>([
    ["viewer", false],
    ["operator", true],
  ])("let a %s edit journals: %s", async (role, allowed) => {
    stubJournals();
    renderJournalPages("/journals", sessionOf(role));
    await screen.findByText("Basil");
    for (const name of ["Create", "Manage Tags"]) {
      expect(button(name) !== null).toBe(allowed);
    }
  });

  it.each<[UserRole, boolean]>([
    ["operator", false],
    ["admin", true],
  ])("let a %s read the live logs: %s", async (role, allowed) => {
    const user = userEvent.setup();
    stubApi({
      "GET /ping": {},
      "GET /system/status": {
        process: {},
        system: {},
        database: {},
        timelapse: {},
      },
    });
    renderWithProviders(<SystemSettings />, sessionOf(role));
    await user.click(screen.getByRole("button", { name: "Status" }));
    await screen.findByRole("button", { name: "Process" });
    expect(screen.queryByText("Live logs") !== null).toBe(allowed);
  });
});

describe("the users page", () => {
  it("is only in the menu of admins", () => {
    const links = (isAdmin: boolean) =>
      getNavbarItems([], [], [], isAdmin)["settings"]!.links!.map(
        ({ href }) => href,
      );
    expect(links(true)).toContain("/settings/users");
    expect(links(false)).not.toContain("/settings/users");
  });

  it("offers an operator nothing", async () => {
    renderWithProviders(<UserSettings />, sessionOf("operator"));
    await screen.findByRole("alert");
    expect(button("Add user")).toBeNull();
  });
});
