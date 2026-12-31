import type { SDBCameraSettings } from "@sproot/common/database/SDBCameraSettings";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLoaderData } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { chooseOption } from "../../../test/forms";
import { renderWithProviders } from "../../../test/render";
import LiveView from "../LiveView";

vi.mock("../components/ImageOrVideoDisplay", () => ({
  default: ({ camera }: { camera: SDBCameraSettings }) => (
    <p>Showing {camera.name}</p>
  ),
}));
vi.mock("../components/TimelapseDetails", () => ({ default: () => null }));
vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useLoaderData: vi.fn(),
}));

const STORAGE_KEY = "sproot-live-view-camera-id";
const camera = (id: number, name: string) =>
  ({ id, name }) as SDBCameraSettings;
const BENCH = camera(1, "Bench");
const SHELF = camera(2, "Shelf");
const DOOR = camera(3, "Door");

const load = (cameraSettings: SDBCameraSettings[]) =>
  vi.mocked(useLoaderData).mockReturnValue({ cameraSettings });

function renderPage(cameras: SDBCameraSettings[]) {
  load(cameras);
  const { rerender } = renderWithProviders(<LiveView />);
  return {
    user: userEvent.setup(),
    reload: (next: SDBCameraSettings[]) => {
      load(next);
      rerender(<LiveView />);
    },
  };
}

const shown = () => screen.queryByText(/^Showing/)?.textContent;

describe("LiveView", () => {
  it("shows nothing without cameras", () => {
    renderPage([]);
    expect(shown()).toBeUndefined();
  });

  it("shows the only camera, without a choice", () => {
    localStorage.setItem(STORAGE_KEY, "2");
    renderPage([BENCH]);
    expect(shown()).toBe("Showing Bench");
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("shows the first camera until one is chosen, and remembers it", async () => {
    const { user } = renderPage([BENCH, SHELF]);
    expect(shown()).toBe("Showing Bench");
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();

    await chooseOption(user, "Camera", "Shelf");
    expect(shown()).toBe("Showing Shelf");
    expect(localStorage.getItem(STORAGE_KEY)).toBe("2");
  });

  it("starts with the remembered camera", () => {
    localStorage.setItem(STORAGE_KEY, "2");
    renderPage([BENCH, SHELF]);
    expect(shown()).toBe("Showing Shelf");
    expect(screen.getByRole("combobox")).toHaveValue("Shelf");
  });

  it("falls back to the first camera while the chosen one is gone", async () => {
    const { user, reload } = renderPage([BENCH, SHELF, DOOR]);
    await chooseOption(user, "Camera", "Shelf");
    reload([DOOR, SHELF]);
    expect(shown()).toBe("Showing Shelf");
    reload([BENCH, DOOR]);
    expect(shown()).toBe("Showing Bench");
    reload([BENCH, SHELF]);
    expect(shown()).toBe("Showing Shelf");
  });
});
