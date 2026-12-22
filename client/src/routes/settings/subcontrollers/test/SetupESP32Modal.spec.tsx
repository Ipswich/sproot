import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PROTOCOL_VERSION } from "@sproot/common/esp32/Protocol";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { stubApi } from "../../../../test/api";
import { renderWithProviders } from "../../../../test/render";
import {
  readDeviceAsync,
  resetDeviceAsync,
  runSetupAsync,
  SetupCancelled,
  SetupError,
} from "../esp32/runSetup";
import SetupESP32Modal from "../SetupESP32Modal";
import SubcontrollerSettings from "../SubcontrollerSettings";
import type { SetupTarget } from "../setup/setupPlan";

vi.mock("../esp32/runSetup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../esp32/runSetup")>()),
  readDeviceAsync: vi.fn(),
  resetDeviceAsync: vi.fn(),
  runSetupAsync: vi.fn(),
}));

const DEVICE = {
  hostName: "sproot-a.local",
  version: "1.0.0",
  protocol: PROTOCOL_VERSION,
  ssid: "Barn",
};
const RESULT = { id: 1, hostName: "sproot-a.local", apPassword: "secret-ap" };
const TARGET = { id: 1, name: "Greenhouse", hostName: "sproot-a.local" };
const PORT = { name: "port" };
const requestPort = vi.fn();

function renderModal(target?: SetupTarget) {
  stubApi({
    "GET /subcontrollers/firmware/esp32/manifest": { version: "1.1.0" },
  });
  const onClose = vi.fn();
  renderWithProviders(
    <SetupESP32Modal opened onClose={onClose} target={target} flashByDefault />,
  );
  return { onClose, user: userEvent.setup() };
}
type User = ReturnType<typeof userEvent.setup>;

const button = (name: string) => screen.getByRole("button", { name });
const selectDevice = (user: User) => user.click(button("Select device"));
const setupOptions = () => vi.mocked(runSetupAsync).mock.lastCall![0];

beforeEach(() => {
  requestPort.mockReset().mockResolvedValue(PORT);
  vi.stubGlobal(
    "navigator",
    Object.create(navigator, { serial: { value: { requestPort } } }),
  );
  vi.mocked(readDeviceAsync).mockReset().mockResolvedValue(DEVICE);
  vi.mocked(resetDeviceAsync).mockReset().mockResolvedValue();
  vi.mocked(runSetupAsync).mockReset().mockResolvedValue(RESULT);
});

describe("SetupESP32Modal", () => {
  it("explains that the browser cannot use USB devices", () => {
    vi.unstubAllGlobals();
    renderModal();
    expect(
      screen.getByText("This browser can't use USB devices"),
    ).toBeVisible();
    expect(button("Select device")).toBeDisabled();
  });

  it("needs a device before anything can be done", () => {
    renderModal();
    expect(button("Flash")).toBeDisabled();
    expect(button("Erase Wi-Fi and key")).toBeDisabled();
  });

  it("does nothing when the port picker is closed", async () => {
    requestPort.mockRejectedValue(
      Object.assign(new Error("Closed"), { name: "NotFoundError" }),
    );
    const { user } = renderModal();
    await selectDevice(user);
    expect(readDeviceAsync).not.toHaveBeenCalled();
    expect(button("Select device")).toBeEnabled();
  });

  it("says why when the port cannot be opened", async () => {
    requestPort.mockRejectedValue(new Error("Access denied"));
    const { user } = renderModal();
    await selectDevice(user);
    expect(await screen.findByText("Access denied")).toBeVisible();
  });

  it("sets up a device that keeps its Wi-Fi", async () => {
    const { user } = renderModal();
    await selectDevice(user);
    expect(await screen.findByText("sproot-a, firmware 1.0.0")).toBeVisible();
    await user.type(screen.getByLabelText("Name"), " Tent ");
    await user.click(button("Flash"));

    expect(await screen.findByText("The device is connected")).toBeVisible();
    expect(screen.getByText("secret-ap")).toBeVisible();
    expect(setupOptions()).toMatchObject({
      port: PORT,
      flash: true,
      eraseAll: false,
      wifi: { keep: true },
      name: "Tent",
    });
  });

  it("only configures a device that runs the current firmware", async () => {
    vi.mocked(readDeviceAsync).mockResolvedValue({
      ...DEVICE,
      version: "1.1.0",
    });
    const { user } = renderModal();
    await selectDevice(user);
    await user.click(await screen.findByRole("button", { name: "Configure" }));
    await screen.findByText("The device is connected");
    expect(setupOptions()).toMatchObject({ flash: false });
    expect(screen.queryByText("Flash the firmware")).toBeNull();
  });

  it("checks the Wi-Fi details for a device without any", async () => {
    vi.mocked(readDeviceAsync).mockResolvedValue({ ...DEVICE, ssid: "" });
    const { user } = renderModal();
    await selectDevice(user);
    const network = await screen.findByLabelText(/Wi-Fi network/);
    expect(button("Erase Wi-Fi and key")).toBeDisabled();
    await user.click(button("Flash"));
    expect(runSetupAsync).not.toHaveBeenCalled();

    await user.type(network, "Shed");
    await user.type(screen.getByLabelText("Wi-Fi password"), "longenough");
    await user.click(button("Flash"));
    await screen.findByText("The device is connected");
    expect(setupOptions()).toMatchObject({
      wifi: { keep: false, ssid: "Shed", password: "longenough" },
    });
  });

  it("flashes everything again and asks for Wi-Fi on a factory reset", async () => {
    const { user } = renderModal();
    await selectDevice(user);
    await screen.findByText("sproot-a, firmware 1.0.0");
    await user.click(screen.getByRole("checkbox", { name: /Factory reset/ }));
    expect(
      screen.getByRole("checkbox", { name: /Flash firmware/ }),
    ).toBeChecked();
    expect(screen.getByLabelText(/Wi-Fi network/)).toBeVisible();
  });

  it("can only flash a board that never answered", async () => {
    vi.mocked(readDeviceAsync).mockRejectedValue(
      new SetupError("identify", "No answer"),
    );
    const { user } = renderModal();
    await selectDevice(user);
    expect(await screen.findByText("No answer")).toBeVisible();
    expect(button("Flash")).toBeEnabled();
    expect(button("Erase Wi-Fi and key")).toBeDisabled();
  });

  it("refuses another board than the one being set up", async () => {
    vi.mocked(readDeviceAsync).mockResolvedValue({
      ...DEVICE,
      hostName: "sproot-b.local",
    });
    const { user } = renderModal(TARGET);
    await selectDevice(user);
    expect(await screen.findByText("This is not sproot-a.")).toBeVisible();
    expect(button("Flash")).toBeDisabled();
  });

  it("asks for Wi-Fi during setup and continues with the answer", async () => {
    let answer: unknown;
    vi.mocked(runSetupAsync).mockImplementation(async (options) => {
      options.onStep("identify");
      answer = await options.askForWifi({ ...DEVICE, ssid: "" });
      return RESULT;
    });
    const { user } = renderModal();
    await selectDevice(user);
    await screen.findByText("sproot-a, firmware 1.0.0");
    await user.click(button("Flash"));
    await user.type(await screen.findByLabelText(/Wi-Fi network/), "Shed");
    await user.click(button("Continue"));
    await screen.findByText("The device is connected");
    expect(answer).toEqual({ ssid: "Shed", password: "" });
  });

  it("cannot be closed while it runs, and goes back when cancelled", async () => {
    vi.mocked(runSetupAsync).mockImplementation(
      (options) =>
        new Promise((_, reject) => {
          options.onStep("identify");
          options.signal.addEventListener("abort", () =>
            reject(new SetupCancelled()),
          );
        }),
    );
    const { onClose, user } = renderModal();
    await selectDevice(user);
    await screen.findByText("sproot-a, firmware 1.0.0");
    await user.click(button("Flash"));
    await screen.findByText("Identify the device");
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    await user.click(button("Cancel"));
    expect(
      await screen.findByRole("button", { name: "Select device" }),
    ).toBeVisible();
  });

  it("shows why setup stopped, and does not flash again after going back", async () => {
    vi.mocked(runSetupAsync).mockImplementation(async (options) => {
      options.onStep("connect");
      throw new SetupError("connect", "It never connected", "Check the Wi-Fi");
    });
    const { user } = renderModal();
    await selectDevice(user);
    await screen.findByText("sproot-a, firmware 1.0.0");
    await user.click(button("Flash"));
    expect(await screen.findByText("It never connected")).toBeVisible();
    expect(screen.getByText("Check the Wi-Fi")).toBeVisible();

    await user.click(button("Back to setup"));
    expect(
      screen.getByRole("checkbox", { name: /Flash firmware/ }),
    ).not.toBeChecked();
  });

  it("erases the Wi-Fi and key", async () => {
    const { user } = renderModal();
    await selectDevice(user);
    await waitFor(() => expect(button("Erase Wi-Fi and key")).toBeEnabled());
    await user.click(button("Erase Wi-Fi and key"));
    const confirm = await screen.findByRole("button", {
      name: "Confirm erase",
    });
    await waitFor(() => expect(confirm).toBeEnabled(), { timeout: 3000 });
    await user.click(confirm);
    expect(await screen.findByText("The device was reset")).toBeVisible();
    expect(resetDeviceAsync).toHaveBeenCalledWith(PORT, expect.anything());
  });

  it("lists a new device without reloading the page", async () => {
    const responses: Record<string, unknown> = {
      "GET /subcontrollers": { recognized: [], unrecognized: [] },
      "GET /subcontrollers/firmware/esp32/manifest": { version: "1.1.0" },
      "GET /subcontrollers/1/connection-status": { online: true },
    };
    stubApi(responses);
    const user = userEvent.setup();
    renderWithProviders(<SubcontrollerSettings />);
    await user.click(button("Set up ESP32"));
    await user.click(
      await screen.findByRole("button", { name: "Select device" }),
    );
    await screen.findByText("sproot-a, firmware 1.0.0");
    responses["GET /subcontrollers"] = {
      recognized: [TARGET],
      unrecognized: [],
    };
    await user.click(button("Flash"));
    expect(await screen.findByText("Greenhouse")).toBeInTheDocument();
  });

  it("keeps the network but not the password for the next device", async () => {
    stubApi({
      "GET /subcontrollers": { recognized: [], unrecognized: [] },
      "GET /subcontrollers/firmware/esp32/manifest": { version: "1.1.0" },
    });
    vi.mocked(runSetupAsync).mockImplementation(async (options) => {
      await options.askForWifi({ ...DEVICE, ssid: "" });
      return RESULT;
    });
    const user = userEvent.setup();
    renderWithProviders(<SubcontrollerSettings />);
    const readDevice = async () => {
      await user.click(button("Set up ESP32"));
      await user.click(
        await screen.findByRole("button", { name: "Select device" }),
      );
      await screen.findByText("sproot-a, firmware 1.0.0");
    };

    await readDevice();
    await user.click(button("Flash"));
    await user.type(await screen.findByLabelText(/Wi-Fi network/), "Shed");
    await user.type(screen.getByLabelText("Wi-Fi password"), "longenough");
    await user.click(button("Continue"));
    await user.click(await screen.findByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await readDevice();
    await user.click(
      screen.getByRole("radio", { name: "Enter new Wi-Fi credentials" }),
    );
    expect(screen.getByLabelText(/Wi-Fi network/)).toHaveValue("Shed");
    expect(screen.getByLabelText("Wi-Fi password")).toHaveValue("");
  });
});
