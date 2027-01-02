import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { type ApiFailure, stubApi } from "../../../../test/api";
import { renderWithProviders } from "../../../../test/render";
import SystemSettings from "../SystemSettings";

vi.mock("../LogStreamWithTerminal", () => ({ default: () => null }));
vi.mock("../CameraSettingsAccordionItem", () => ({ default: () => null }));

const REFUSED = { status: 503, details: ["Refused"] };
const SETTINGS = {
  "sensors.data_retention": "2 weeks",
  "outputs.data_retention": null,
  "system.backup_retention": "30 days",
  "system.log_debug": false,
  "system.latitude": "40.5",
  "system.longitude": null,
};

function renderPage(failures: Record<string, ApiFailure> = {}) {
  const responses: Record<string, unknown> = {
    "GET /ping": {},
    "GET /system/status": {
      process: { uptime: 7200, memoryUsage: 1, heapUsage: 2, cpuUsage: 3 },
      system: { totalDiskSize: 2048, freeDiskSize: 1024 },
      database: {
        size: 5,
        connectionsFree: 6,
        connectionsUsed: 7,
        pendingAcquires: 8,
        pendingCreates: 9,
      },
      timelapse: {
        imageCount: 4,
        directorySize: 12,
      },
    },
    "GET /settings": SETTINGS,
    "PATCH /settings": SETTINGS,
    "GET /system/backups": ["first.sproot"],
    "GET /system/backups/create/status": { isGeneratingBackup: false },
    "POST /system/backups/create": "Backup creation queued.",
    "POST /system/backups/restore": "Backup restore queued.",
    "POST /system/power-off": "System is powering off.",
  };
  const api = stubApi(responses);
  for (const [route, failure] of Object.entries(failures)) {
    api.fail(route, failure);
  }
  renderWithProviders(<SystemSettings />);
  return { api, responses, user: userEvent.setup({ applyAccept: false }) };
}
type User = ReturnType<typeof userEvent.setup>;

const button = (name: string) => screen.getByRole("button", { name });
const open = (user: User, name: string) =>
  user.click(screen.getByRole("button", { name }));

describe("SystemSettings", () => {
  it("shows the status of the system", async () => {
    const { user } = renderPage();
    await open(user, "Status");
    await user.click(await screen.findByRole("button", { name: "Process" }));
    await waitFor(() => expect(screen.getByText("2.00 hours")).toBeVisible());
    await user.click(button("Timelapse"));
    await waitFor(() => expect(screen.getByText("12.00 MB")).toBeVisible());
  });

  it("says why when the status cannot be loaded", async () => {
    const { user } = renderPage({ "GET /system/status": REFUSED });
    await open(user, "Status");
    expect(await screen.findByText("Refused")).toBeVisible();
  });

  describe("application settings", () => {
    async function openSettings(user: User) {
      await open(user, "Application Settings");
      await waitFor(() =>
        expect(screen.getByLabelText("Latitude")).toHaveValue("40.5"),
      );
    }

    it("saves only what changed", async () => {
      const { api, responses, user } = renderPage();
      await openSettings(user);
      expect(button("Save settings")).toBeDisabled();
      await user.type(screen.getByLabelText("Longitude"), " -74 ");
      expect(screen.getByText("You have unsaved changes.")).toBeVisible();
      responses["PATCH /settings"] = responses["GET /settings"] = {
        ...SETTINGS,
        "system.longitude": "-74",
      };
      await user.click(button("Save settings"));

      expect(
        await screen.findByText("Application settings updated."),
      ).toBeVisible();
      expect(api.changes()).toMatchObject([
        { method: "PATCH", path: "/settings" },
      ]);
      expect(api.changes()[0]?.body).toEqual({ "system.longitude": "-74" });
      expect(screen.getByLabelText("Longitude")).toHaveValue("-74");
      expect(button("Save settings")).toBeDisabled();
    });

    it("keeps what was saved when an earlier load answers later", async () => {
      const { responses, user } = renderPage();
      await openSettings(user);
      let answer!: (response: Response) => void;
      const slowAnswer = new Promise<Response>((resolve) => {
        answer = resolve;
      });
      const answerRequest = vi.mocked(fetch).getMockImplementation()!;
      const slowLoad = vi.fn(() => slowAnswer);
      vi.mocked(fetch).mockImplementation((input, init) =>
        String(input).endsWith("/settings") && init?.method !== "PATCH"
          ? slowLoad()
          : answerRequest(input, init),
      );
      act(() => window.dispatchEvent(new Event("visibilitychange")));
      await waitFor(() => expect(slowLoad).toHaveBeenCalled());

      responses["PATCH /settings"] = { ...SETTINGS, "system.longitude": "-74" };
      await user.type(screen.getByLabelText("Longitude"), "-74");
      await user.click(button("Save settings"));
      await screen.findByText("Application settings updated.");
      await act(async () => {
        answer(Response.json({ content: { data: SETTINGS } }));
        // Nothing shows when the load is over, so this leaves time for it to be read and shown.
        await new Promise((resolve) => setTimeout(resolve, 100));
      });
      expect(screen.getByLabelText("Longitude")).toHaveValue("-74");
    });

    it("changes how long data is kept", async () => {
      const { api, user } = renderPage();
      await openSettings(user);
      const outputs = screen
        .getByText("Output Data")
        .closest<HTMLElement>(".mantine-Paper-root")!;
      await user.click(within(outputs).getByRole("radio", { name: "Custom" }));
      await user.click(within(outputs).getByRole("combobox", { name: "Unit" }));
      await user.click(await screen.findByRole("option", { name: "Months" }));
      await user.click(button("Save settings"));
      await waitFor(() => expect(api.changes()).toHaveLength(1));
      expect(api.changes()[0]?.body).toEqual({
        "outputs.data_retention": "30 months",
      });
    });

    it("does not save an empty retention period", async () => {
      const { api, user } = renderPage();
      await openSettings(user);
      const sensors = screen
        .getByText("Sensor Data")
        .closest<HTMLElement>(".mantine-Paper-root")!;
      const period = within(sensors).getByLabelText("Retention period");
      expect(period).toHaveValue("2");
      await user.clear(period);
      await user.click(button("Save settings"));
      expect(
        await screen.findByText("Enter a retention period greater than zero."),
      ).toBeVisible();
      expect(api.changes()).toEqual([]);
    });

    it("goes back to the saved settings", async () => {
      const { user } = renderPage();
      await openSettings(user);
      await user.clear(screen.getByLabelText("Latitude"));
      await user.type(screen.getByLabelText("Latitude"), "999");
      await user.click(button("Save settings"));
      expect(
        screen.getByText("Enter a latitude between -90 and 90."),
      ).toBeVisible();
      await user.click(button("Reset"));
      expect(screen.getByLabelText("Latitude")).toHaveValue("40.5");
      expect(screen.queryByText(/Enter a latitude/)).toBeNull();
    });

    it("keeps the changes and shows why when saving fails", async () => {
      const { user } = renderPage({ "PATCH /settings": REFUSED });
      await openSettings(user);
      await user.type(screen.getByLabelText("Longitude"), "5");
      await user.click(button("Save settings"));
      expect(await screen.findByText("Refused")).toBeVisible();
      expect(screen.getByLabelText("Longitude")).toHaveValue("5");
    });

    it("keeps unsaved changes while the server is offline", async () => {
      const { api, user } = renderPage();
      await openSettings(user);
      await user.type(screen.getByLabelText("Longitude"), "5");
      api.fail("GET /ping", REFUSED);
      await screen.findByText("Server is offline", {}, { timeout: 4000 });
      api.stopFailing("GET /ping");
      await waitFor(
        () => expect(screen.queryByText("Server is offline")).toBeNull(),
        { timeout: 4000 },
      );
      expect(screen.getByLabelText("Longitude")).toHaveValue("5");
    }, 10000);
  });

  describe("backups", () => {
    const FILE = new File(["data"], "mine.sproot");
    async function chooseFile(user: User) {
      await open(user, "Backups");
      await user.upload(
        document.querySelector<HTMLInputElement>(
          "input[type=file]:not([id=backup-upload-input])",
        )!,
        FILE,
      );
      await user.click(button("Upload"));
      return screen.findByRole("dialog", { name: "Restore from backup?" });
    }

    it("lists a new backup once it is ready", async () => {
      const { api, responses, user } = renderPage();
      await open(user, "Backups");
      expect(await screen.findByText("first.sproot")).toBeVisible();
      responses["GET /system/backups/create/status"] = {
        isGeneratingBackup: true,
      };
      await user.click(button("Create"));
      await waitFor(() => expect(button("Create")).toBeDisabled());
      expect(api.changes()).toMatchObject([{ path: "/system/backups/create" }]);

      responses["GET /system/backups/create/status"] = {
        isGeneratingBackup: false,
      };
      responses["GET /system/backups"] = ["first.sproot", "second.sproot"];
      expect(
        await screen.findByText("second.sproot", {}, { timeout: 4000 }),
      ).toBeVisible();
      expect(button("Create")).toBeEnabled();
    });

    it("lists a backup that was ready before its status was read", async () => {
      const { responses, user } = renderPage();
      await open(user, "Backups");
      await screen.findByText("first.sproot");
      responses["GET /system/backups"] = ["first.sproot", "second.sproot"];
      await user.click(button("Create"));
      expect(await screen.findByText("second.sproot")).toBeVisible();
    });

    it("says why when a backup could not be created", async () => {
      const { user } = renderPage({ "POST /system/backups/create": REFUSED });
      await open(user, "Backups");
      await user.click(button("Create"));
      expect(await screen.findByText("Refused")).toBeVisible();
    });

    it("downloads the backup that is picked", async () => {
      const { user } = renderPage();
      await open(user, "Backups");
      expect(button("Download")).toBeDisabled();
      await user.click(await screen.findByText("first.sproot"));
      await user.click(button("Download"));
      expect(document.querySelector("iframe")?.src).toMatch(
        /\/system\/backups\/download\/first\.sproot$/,
      );
    });

    it("restores a file only after confirming", async () => {
      const { api, user } = renderPage();
      const dialog = await chooseFile(user);
      expect(api.changes()).toEqual([]);
      expect(dialog).toHaveTextContent(
        /including its users and their passwords/,
      );
      await user.click(within(dialog).getByRole("button", { name: "Confirm" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      const [upload] = api.changes();
      expect(upload?.path).toBe("/system/backups/restore");
      expect(upload?.body).toBe(FILE);
      expect(screen.queryByText("mine.sproot")).toBeNull();
      expect(button("Upload")).toBeDisabled();
    });

    it("stays open and shows why when a file cannot be restored", async () => {
      const { user } = renderPage({ "POST /system/backups/restore": REFUSED });
      const dialog = await chooseFile(user);
      await user.click(within(dialog).getByRole("button", { name: "Confirm" }));
      expect(await screen.findByText("Refused")).toBeVisible();
      expect(dialog).toBeVisible();
    });
  });

  describe("restarting", () => {
    it("restarts only after confirming", async () => {
      const { api, user } = renderPage();
      await user.click(button("Restart"));
      const dialog = await screen.findByRole("dialog");
      expect(api.changes()).toEqual([]);
      await user.click(within(dialog).getByRole("button", { name: "Confirm" }));
      await waitFor(() =>
        expect(api.changes()).toMatchObject([{ path: "/system/power-off" }]),
      );
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    });

    it("says why when it could not restart", async () => {
      const { user } = renderPage({ "POST /system/power-off": REFUSED });
      await user.click(button("Restart"));
      await user.click(
        within(await screen.findByRole("dialog")).getByRole("button", {
          name: "Confirm",
        }),
      );
      expect(await screen.findByText("Refused")).toBeVisible();
    });
  });
});
