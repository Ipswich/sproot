import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import ConfirmDeleteButton from "../ConfirmDeleteButton";
import FormButtons from "../FormButtons";

const CANCEL = <button type="button">Cancel</button>;
const SAVE = <button type="submit">Save</button>;

function pushedRight(name: string): boolean {
  const button = screen.getByRole("button", { name });
  return button.closest('[style*="margin-left: auto"]') !== null;
}

describe("FormButtons", () => {
  it("puts the negative button on the left and the positive one on the right", () => {
    renderWithProviders(<FormButtons positive={SAVE} negative={CANCEL} />);

    expect(
      screen.getAllByRole("button").map((button) => button.textContent),
    ).toEqual(["Cancel", "Save"]);
    expect(pushedRight("Cancel")).toBe(false);
    expect(pushedRight("Save")).toBe(true);
  });

  it("keeps a positive button on the right when it is alone", () => {
    renderWithProviders(<FormButtons positive={SAVE} />);

    expect(pushedRight("Save")).toBe(true);
  });

  it("keeps a negative button on the left when it is alone", () => {
    renderWithProviders(<FormButtons negative={CANCEL} />);

    expect(pushedRight("Cancel")).toBe(false);
  });

  it("saves on Enter, although the delete button comes first", async () => {
    const onSave = vi.fn();
    const onDelete = vi.fn();
    renderWithProviders(
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSave();
        }}
      >
        <input aria-label="Name" />
        <FormButtons
          negative={<ConfirmDeleteButton onConfirm={onDelete} />}
          positive={SAVE}
        />
      </form>,
    );

    await userEvent.type(screen.getByLabelText("Name"), "Basil{Enter}");

    expect(onSave).toHaveBeenCalledOnce();
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Delete" })).toBeVisible();
  });
});
