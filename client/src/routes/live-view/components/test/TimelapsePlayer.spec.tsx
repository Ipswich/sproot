import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../../../../test/render";
import TimelapsePlayer from "../TimelapsePlayer";

const DAYS = ["2026-03-10", "2026-03-12"];

function renderPlayer(days = DAYS) {
  renderWithProviders(<TimelapsePlayer cameraId={2} days={days} />);
  return userEvent.setup();
}

const player = () => document.querySelector("video")!;

describe("TimelapsePlayer", () => {
  it("plays each day after the one before it, and stops after the last", () => {
    renderPlayer();
    expect(player().src).toMatch(
      /\/api\/v2\/camera\/2\/timelapse\/days\/2026-03-10\/video$/,
    );

    fireEvent.ended(player());
    expect(player().src).toMatch(/2026-03-12\/video$/);

    fireEvent.ended(player());
    expect(player().src).toMatch(/2026-03-12\/video$/);
    expect(screen.getByText("12 March 2026 (2 of 2)")).toBeVisible();
  });

  it("moves between days with the buttons", async () => {
    const user = renderPlayer();
    const previous = screen.getByRole("button", { name: "Previous day" });
    const next = screen.getByRole("button", { name: "Next day" });
    expect(previous).toBeDisabled();

    await user.click(next);
    expect(screen.getByLabelText("Timelapse of 12 March 2026")).toBeVisible();
    expect(next).toBeDisabled();

    await user.click(previous);
    expect(screen.getByLabelText("Timelapse of 10 March 2026")).toBeVisible();
  });

  it("keeps the playback speed for the next day", () => {
    renderPlayer();
    player().playbackRate = 2;
    fireEvent(player(), new Event("ratechange"));
    expect(player().defaultPlaybackRate).toBe(2);
  });

  it("takes the shape of the video, and keeps it until the next one loads", () => {
    renderPlayer();
    Object.defineProperties(player(), {
      videoWidth: { value: 1000 },
      videoHeight: { value: 2000 },
    });
    fireEvent.loadedMetadata(player());
    expect(player().style.aspectRatio).toBe("0.5 / 1");

    fireEvent.ended(player());
    expect(player().style.aspectRatio).toBe("0.5 / 1");
  });

  it("stays on the day being played when the list of days changes", async () => {
    const { rerender } = renderWithProviders(
      <TimelapsePlayer cameraId={2} days={DAYS} />,
    );
    fireEvent.ended(player());

    rerender(<TimelapsePlayer cameraId={2} days={["2026-03-12"]} />);
    expect(player().src).toMatch(/2026-03-12\/video$/);

    rerender(<TimelapsePlayer cameraId={2} days={["2026-04-01"]} />);
    expect(player().src).toMatch(/2026-04-01\/video$/);
  });

  it("says which day could not be played until another one is chosen", async () => {
    const user = renderPlayer();
    fireEvent.error(player());
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Could not play the video for 10 March 2026.",
    );

    await user.click(screen.getByRole("button", { name: "Next day" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("leaves out the count when there is only one day", () => {
    renderPlayer(["2026-03-10"]);
    expect(screen.getByText("10 March 2026")).toBeVisible();
  });
});
