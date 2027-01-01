import { Accordion } from "@mantine/core";
import type { CameraSettings } from "@sproot/common/api/v2/Schemas";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { stubApi } from "../../../../test/api";
import { confirmDelete } from "../../../../test/forms";
import { renderWithProviders } from "../../../../test/render";
import { AUTHENTICATION_OFF } from "../../../../test/sessions";
import { clearRootData, rootLoader } from "../../../utility/Loaders";
import CameraSettingsAccordionItem from "../CameraSettingsAccordionItem";

const makeCamera = (values: Partial<CameraSettings> = {}): CameraSettings => ({
  id: 1,
  enabled: true,
  name: "Greenhouse",
  captureUrl: "http://cam/capture",
  streamUrl: "http://cam/stream",
  healthUrl: "http://cam/health",
  latestImageRefreshIntervalSeconds: 60,
  timelapseEnabled: true,
  timelapseInterval: 5,
  timelapseStartTime: "08:00",
  timelapseStartOffsetSeconds: null,
  timelapseEndTime: "sunset",
  timelapseEndOffsetSeconds: -1800,
  imageRetentionDays: 90,
  imageRetentionSize: 5000,
  ...values,
});
const SHED = makeCamera({ id: 2, name: "Shed" });
const REFUSAL = { status: 503, details: ["The database is away"] };

let api: ReturnType<typeof stubApi>;
let responses: Record<string, unknown>;
beforeEach(() => {
  responses = {
    "GET /camera": [makeCamera(), SHED],
    "GET /settings": { "system.latitude": "40", "system.longitude": "-74" },
    "PATCH /camera/1/settings": {},
    "POST /camera": makeCamera({ id: 3, name: "Camera 3" }),
    "DELETE /camera/1": "Deleted",
    "DELETE /camera/1/timelapse/images": "Cleared",
    "GET /camera/test/latest-image": {},
    "GET /camera/test/health": {
      ok: true,
      statusCode: 200,
      statusText: "OK",
      contentType: "text/plain",
      bodyPreview: "fine",
    },
  };
  api = stubApi(responses);
  URL.createObjectURL = vi.fn(() => "blob:preview");
  URL.revokeObjectURL = vi.fn();
});

/** The section of a camera, found by the name in its heading. */
async function openCamera(user: UserEvent, name: string) {
  const heading = await screen.findByRole("button", {
    name: new RegExp(`^${name}`),
  });
  if (heading.getAttribute("aria-expanded") !== "true") {
    await user.click(heading);
  }
  const item = heading.closest<HTMLElement>(".mantine-Accordion-item")!;
  await within(item).findByRole("button", { name: "Save" });
  return item;
}

function renderPage() {
  renderWithProviders(
    <Accordion defaultValue="camera-settings">
      <CameraSettingsAccordionItem />
    </Accordion>,
  );
  return userEvent.setup();
}

const save = (item: HTMLElement) =>
  within(item).getByRole("button", { name: "Save" });
const field = (item: HTMLElement, label: string) =>
  within(item).getByLabelText(label);
const setField = (item: HTMLElement, label: string, value: string) =>
  fireEvent.change(field(item, label), { target: { value } });

describe("camera settings", () => {
  it("saves a camera", async () => {
    const user = renderPage();
    const item = await openCamera(user, "Greenhouse");
    setField(item, "Name", "Tomatoes");
    responses["GET /camera"] = [makeCamera({ name: "Tomatoes" }), SHED];
    await user.click(save(item));
    expect(
      await screen.findByText("Camera settings updated."),
    ).toBeInTheDocument();
    const { id: _id, ...expected } = makeCamera({ name: "Tomatoes" });
    expect(api.changes()).toEqual([
      { method: "PATCH", path: "/camera/1/settings", body: expected },
    ]);
  });

  it("takes whole numbers only", async () => {
    const user = renderPage();
    const item = await openCamera(user, "Greenhouse");
    for (const label of [
      "Image Capture Interval (seconds)",
      "Timelapse Interval (minutes)",
      "Image Retention Days",
      "Image Retention Size (MB)",
    ]) {
      await user.clear(field(item, label));
      await user.type(field(item, label), "1.5");
      expect(field(item, label)).toHaveValue("15");
    }
  });

  it("updates the navigation after a change", async () => {
    Object.assign(responses, {
      "GET /authenticate/session": AUTHENTICATION_OFF,
      "GET /sensors/reading-types": {},
      "GET /outputs": [],
    });
    clearRootData();
    expect((await rootLoader()).cameraSettings[0]!.name).toBe("Greenhouse");
    const user = renderPage();
    const item = await openCamera(user, "Greenhouse");
    responses["GET /camera"] = [makeCamera({ name: "Tomatoes" })];
    await user.click(save(item));
    await screen.findByText("Camera settings updated.");
    expect((await rootLoader()).cameraSettings[0]!.name).toBe("Tomatoes");
  });

  it("says why the cameras could not be loaded", async () => {
    api.fail("GET /camera", REFUSAL);
    renderPage();
    expect(await screen.findByText("The database is away")).toBeInTheDocument();
  });

  it("says why saving was refused and keeps the changes", async () => {
    api.fail("PATCH /camera/1/settings", REFUSAL);
    const user = renderPage();
    const item = await openCamera(user, "Greenhouse");
    setField(item, "Name", "Tomatoes");
    await user.click(save(item));
    expect(await screen.findByText("The database is away")).toBeInTheDocument();
    expect(screen.queryByText("Camera settings updated.")).toBeNull();
    expect(field(item, "Name")).toHaveValue("Tomatoes");
  });

  it("keeps unsaved changes to other cameras when one is saved", async () => {
    const user = renderPage();
    const first = await openCamera(user, "Greenhouse");
    const second = await openCamera(user, "Shed");
    setField(second, "Name", "Cellar");
    await user.click(screen.getByRole("button", { name: "Add Camera" }));
    const added = await openCamera(user, "Camera 3");
    setField(added, "Health URL", "http://new/health");
    setField(first, "Name", "Tomatoes");
    responses["GET /camera"] = [makeCamera({ name: "Tomatoes" }), SHED];
    await user.click(save(first));
    await screen.findByText("Camera settings updated.");
    expect(field(second, "Name")).toHaveValue("Cellar");
    expect(field(added, "Health URL")).toHaveValue("http://new/health");
  });

  it("adds a camera", async () => {
    const user = renderPage();
    await openCamera(user, "Greenhouse");
    await user.click(screen.getByRole("button", { name: "Add Camera" }));
    const item = await openCamera(user, "Camera 3");
    responses["GET /camera"] = [
      makeCamera(),
      SHED,
      makeCamera({ id: 3, name: "Camera 3" }),
    ];
    await user.click(save(item));
    await waitFor(() => expect(screen.queryByText(/New camera/)).toBeNull());
    expect(screen.getAllByRole("button", { name: /^Camera 3/ })).toHaveLength(
      1,
    );
    expect(api.changes()).toMatchObject([
      {
        path: "/camera",
        body: {
          name: "Camera 3",
          enabled: false,
          timelapseStartTime: null,
          timelapseEndTime: null,
        },
      },
    ]);
  });

  it("says why adding was refused", async () => {
    api.fail("POST /camera", REFUSAL);
    const user = renderPage();
    await openCamera(user, "Greenhouse");
    await user.click(screen.getByRole("button", { name: "Add Camera" }));
    await user.click(save(await openCamera(user, "Camera 3")));
    expect(await screen.findByText("The database is away")).toBeInTheDocument();
  });

  it("drops a new camera without a request", async () => {
    const user = renderPage();
    await openCamera(user, "Greenhouse");
    await user.click(screen.getByRole("button", { name: "Add Camera" }));
    await confirmDelete(user, await openCamera(user, "Camera 3"));
    await waitFor(() => expect(screen.queryByText(/New camera/)).toBeNull());
    expect(api.changes()).toEqual([]);
  });

  it("deletes a camera", async () => {
    const user = renderPage();
    const item = await openCamera(user, "Greenhouse");
    responses["GET /camera"] = [SHED];
    await confirmDelete(user, item);
    await waitFor(() => expect(screen.queryByText("Greenhouse")).toBeNull());
    expect(api.changes()).toMatchObject([
      { method: "DELETE", path: "/camera/1" },
    ]);
  });

  it("says why deleting was refused", async () => {
    api.fail("DELETE /camera/1", REFUSAL);
    const user = renderPage();
    await confirmDelete(user, await openCamera(user, "Greenhouse"));
    expect(await screen.findByText("The database is away")).toBeInTheDocument();
  });

  it("lists what has to be fixed before saving", async () => {
    const user = renderPage();
    const item = await openCamera(user, "Greenhouse");
    setField(item, "Capture URL", "ftp://cam");
    expect(within(item).getByText(/must use http or https/)).toBeVisible();
    expect(save(item)).toBeDisabled();
  });

  it("can have an empty number while it is typed", async () => {
    const user = renderPage();
    const item = await openCamera(user, "Greenhouse");
    setField(item, "Image Capture Interval (seconds)", "");
    expect(field(item, "Image Capture Interval (seconds)")).toHaveValue("");
    expect(save(item)).toBeDisabled();
  });

  it("explains when solar and lunar events are not available", async () => {
    responses["GET /settings"] = {};
    renderPage();
    expect(
      await screen.findByText("Dynamic time points are unavailable"),
    ).toBeInTheDocument();
  });
});

describe("camera tests", () => {
  const press = async (user: UserEvent, item: HTMLElement, name: string) =>
    user.click(within(item).getByRole("button", { name }));

  it("shows the latest image until it is closed", async () => {
    const user = renderPage();
    const item = await openCamera(user, "Greenhouse");
    await press(user, item, "Test Latest Image");
    const image = await within(item).findByAltText("Greenhouse test preview");
    expect(image).toHaveAttribute("src", "blob:preview");
    await press(user, item, "Close Preview");
    expect(within(item).queryByAltText(/preview/)).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview");
  });

  it("says why an image could not be fetched", async () => {
    api.fail("GET /camera/test/latest-image", REFUSAL);
    const user = renderPage();
    const item = await openCamera(user, "Greenhouse");
    await press(user, item, "Test Latest Image");
    expect(await within(item).findByText("The database is away")).toBeVisible();
  });

  it("previews the stream, and says when it does not load", async () => {
    const user = renderPage();
    const item = await openCamera(user, "Greenhouse");
    await press(user, item, "Preview Stream");
    const image = await within(item).findByAltText("Greenhouse test preview");
    expect(image.getAttribute("src")).toContain(
      `streamUrl=${encodeURIComponent("http://cam/stream")}`,
    );
    fireEvent.error(image);
    expect(
      within(item).getByText(/stream preview could not be loaded/),
    ).toBeVisible();
  });

  it("shows the answer of the health check, and forgets it on a failure", async () => {
    const user = renderPage();
    const item = await openCamera(user, "Greenhouse");
    await press(user, item, "Check Health");
    expect(await within(item).findByText(/200 OK/)).toBeVisible();
    api.fail("GET /camera/test/health", REFUSAL);
    await press(user, item, "Check Health");
    expect(await within(item).findByText("The database is away")).toBeVisible();
    expect(within(item).queryByText(/200 OK/)).toBeNull();
  });
});

describe("timelapse images", () => {
  const clear = (item: HTMLElement) =>
    within(item).getByRole("button", { name: "Clear Timelapse Images" });

  it("are cleared only after confirming", async () => {
    const user = renderPage();
    const item = await openCamera(user, "Greenhouse");
    await user.click(clear(item));
    expect(api.changes()).toEqual([]);
    const confirm = await within(item).findByRole("button", {
      name: "Confirm",
    });
    await waitFor(() => expect(confirm).toBeEnabled(), { timeout: 3000 });
    await user.click(confirm);
    expect(
      await screen.findByText("Timelapse images cleared."),
    ).toBeInTheDocument();
    expect(api.changes()).toMatchObject([
      { method: "DELETE", path: "/camera/1/timelapse/images" },
    ]);
  });

  it("say why clearing was refused", async () => {
    api.fail("DELETE /camera/1/timelapse/images", REFUSAL);
    const user = renderPage();
    const item = await openCamera(user, "Greenhouse");
    await user.click(clear(item));
    const confirm = await within(item).findByRole("button", {
      name: "Confirm",
    });
    await waitFor(() => expect(confirm).toBeEnabled(), { timeout: 3000 });
    await user.click(confirm);
    expect(await screen.findByText("The database is away")).toBeInTheDocument();
  });
});
