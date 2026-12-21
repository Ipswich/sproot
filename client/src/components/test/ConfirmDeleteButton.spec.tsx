import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import ConfirmDeleteButton from "../ConfirmDeleteButton";

const COOLDOWN_MS = 1000;

describe("ConfirmDeleteButton", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function click() {
    await act(async () => {
      fireEvent.click(screen.getByRole("button"));
    });
  }

  function wait(milliseconds: number) {
    act(() => {
      vi.advanceTimersByTime(milliseconds);
    });
  }

  it("asks for confirmation on the first click instead of deleting", async () => {
    const onConfirm = vi.fn();
    renderWithProviders(<ConfirmDeleteButton onConfirm={onConfirm} />);
    expect(screen.getByRole("button")).toHaveTextContent("Delete");

    await click();

    expect(screen.getByRole("button")).toHaveTextContent("Confirm");
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("ignores a second click until the cooldown ends", async () => {
    const onConfirm = vi.fn();
    renderWithProviders(<ConfirmDeleteButton onConfirm={onConfirm} />);

    await click();
    wait(COOLDOWN_MS - 1);
    expect(screen.getByRole("button")).toBeDisabled();
    await click();
    expect(onConfirm).not.toHaveBeenCalled();

    wait(1);
    expect(screen.getByRole("button")).toBeEnabled();
  });

  it("deletes once when confirmed, then goes back to the start", async () => {
    const onConfirm = vi.fn();
    renderWithProviders(<ConfirmDeleteButton onConfirm={onConfirm} />);

    await click();
    wait(COOLDOWN_MS);
    await click();

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button")).toHaveTextContent("Delete");
  });

  it("does nothing while disabled", async () => {
    renderWithProviders(<ConfirmDeleteButton onConfirm={vi.fn()} disabled />);

    await click();

    expect(screen.getByRole("button")).toHaveTextContent("Delete");
  });

  it("names the icon button for screen readers in both states", async () => {
    renderWithProviders(
      <ConfirmDeleteButton kind="icon" onConfirm={vi.fn()} />,
    );
    expect(screen.getByRole("button")).toHaveAccessibleName("Delete");

    await click();

    expect(screen.getByRole("button")).toHaveAccessibleName("Confirm delete");
  });
});
