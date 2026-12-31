import type { SDBCameraSettings } from "@sproot/common/database/SDBCameraSettings";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubApi } from "../../../../test/api";
import { renderWithProviders } from "../../../../test/render";
import TimelapseDetails from "../TimelapseDetails";

const CAMERA = {
  id: 1,
  name: "Greenhouse",
  timelapseEnabled: true,
} as SDBCameraSettings;

const DAYS = [
  { day: "2026-03-10", video: "ready" },
  { day: "2026-03-11", video: "pending" },
  { day: "2026-03-12", video: "ready" },
];

function renderDetails(camera = CAMERA) {
  const api = stubApi({ "GET /camera/1/timelapse/days": DAYS });
  renderWithProviders(<TimelapseDetails camera={camera} />);
  return { api, user: userEvent.setup() };
}

const player = () => document.querySelector("video");
const downloadFrame = () => document.querySelector("iframe");

describe("TimelapseDetails", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date(2026, 2, 20, 10, 30),
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    downloadFrame()?.remove();
  });

  it("downloads every day until dates are picked", async () => {
    const { user } = renderDetails();
    expect(
      await screen.findByText(/Video ready for 2 of 3 days/),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Download Images" }));
    expect(downloadFrame()?.src).toMatch(
      /\/api\/v2\/camera\/1\/timelapse\/archive$/,
    );
  });

  it("downloads and describes only the picked days", async () => {
    const { user } = renderDetails();
    await screen.findByText(/Video ready for 2 of 3 days/);
    await user.click(screen.getByLabelText("Dates"));
    await user.click(
      await screen.findByRole("button", { name: "11 March 2026" }),
    );
    await user.click(
      await screen.findByRole("button", { name: "12 March 2026" }),
    );
    expect(
      await screen.findByText(/Video ready for 1 of 2 days/),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Download Video" }));
    expect(downloadFrame()?.src).toMatch(
      /\/timelapse\/video\?from=2026-03-11&to=2026-03-12$/,
    );
  });

  it("plays only the picked days, once asked to", async () => {
    const { user } = renderDetails();
    const watch = await screen.findByRole("button", { name: "Watch Video" });
    await waitFor(() => expect(watch).toBeEnabled());
    expect(player()).toBeNull();

    await user.click(watch);
    expect(player()?.src).toMatch(/\/timelapse\/days\/2026-03-10\/video$/);
    expect(screen.getByText("10 March 2026 (1 of 2)")).toBeVisible();

    await user.click(screen.getByLabelText("Dates"));
    await user.click(
      await screen.findByRole("button", { name: "11 March 2026" }),
    );
    await user.click(
      await screen.findByRole("button", { name: "12 March 2026" }),
    );
    expect(player()?.src).toMatch(/\/timelapse\/days\/2026-03-12\/video$/);

    await user.click(screen.getByRole("button", { name: "Hide Video" }));
    expect(player()).toBeNull();
  });

  it("cannot play when no day has a video", async () => {
    stubApi({
      "GET /camera/1/timelapse/days": [{ day: "2026-03-11", video: "pending" }],
    });
    renderWithProviders(<TimelapseDetails camera={CAMERA} />);
    await screen.findByText(/Video ready for 0 of 1 day/);
    expect(screen.getByRole("button", { name: "Watch Video" })).toBeDisabled();
  });

  it("says why a download was refused", async () => {
    const { user } = renderDetails();
    await user.click(
      await screen.findByRole("button", { name: "Download Images" }),
    );
    const frame = downloadFrame()!;
    const answer = document.implementation.createHTMLDocument();
    answer.body.textContent = JSON.stringify({
      error: { name: "Not Found", details: ["No images for these dates."] },
    });
    Object.defineProperty(frame, "contentDocument", { value: answer });
    fireEvent.load(frame);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No images for these dates.",
    );
    expect(downloadFrame()).toBeNull();
  });

  it("shows nothing when the camera makes no timelapse", () => {
    renderDetails({ ...CAMERA, timelapseEnabled: false });
    expect(screen.queryByText("Greenhouse Timelapse")).toBeNull();
  });
});
