import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ComponentProps, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import type { DateRange } from "../dateRange";
import DateRangePicker from "../DateRangePicker";

const at = (day: number, hour = 0, minute = 0) =>
  new Date(2026, 2, day, hour, minute);

function renderPicker(props: Partial<ComponentProps<typeof DateRangePicker>>) {
  const onChange = vi.fn();
  function Harness() {
    const [value, setValue] = useState<DateRange>([null, null]);
    const [renders, setRenders] = useState(0);
    return (
      <>
        <button onClick={() => setRenders(renders + 1)}>Render again</button>
        <DateRangePicker
          label="Range"
          value={[value[0], value[1]]}
          onChange={(range) => {
            onChange(range);
            setValue(range);
          }}
          {...props}
        />
      </>
    );
  }
  renderWithProviders(<Harness />);
  return { onChange, user: userEvent.setup() };
}
type User = ReturnType<typeof userEvent.setup>;

const field = () => screen.getByLabelText("Range");
const day = (number: number) =>
  screen.findByRole("button", { name: `${number} March 2026` });
async function pick(user: User, ...days: number[]) {
  await user.click(field());
  for (const number of days) {
    await user.click(await day(number));
  }
}

describe("DateRangePicker", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: at(20, 10, 30) });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reports whole days and closes once both are picked", async () => {
    const { onChange, user } = renderPicker({});
    await pick(user, 10, 12);
    expect(onChange.mock.calls).toEqual([
      [[at(10), null]],
      [[at(10), at(12, 23, 59)]],
    ]);
    expect(field()).toHaveTextContent("Mar 10, '26 – Mar 12, '26");
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "12 March 2026" }),
      ).toBeNull(),
    );
  });

  it("shows what belongs below the calendar", async () => {
    const { user } = renderPicker({ children: "Below" });
    await user.click(field());
    expect(await screen.findByText("Below")).toBeVisible();
  });

  it("cannot pick a day that is still to come", async () => {
    const { user } = renderPicker({});
    await user.click(field());
    expect(await day(20)).toBeEnabled();
    expect(await day(21)).toBeDisabled();
  });

  it("reports times only when it closes", async () => {
    const { onChange, user } = renderPicker({
      withTime: true,
      commitOnClose: true,
    });
    await pick(user, 10, 20);
    expect(field()).toHaveTextContent(
      "Mar 10, '26 12:00 AM – Mar 20, '26 10:30 AM",
    );
    fireEvent.change(screen.getByLabelText("Start time"), {
      target: { value: "08:15" },
    });
    expect(onChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(onChange.mock.calls).toEqual([[[at(10, 8, 15), at(20, 10, 30)]]]);
  });

  it("can end at midnight", async () => {
    const { onChange, user } = renderPicker({
      withTime: true,
      commitOnClose: true,
    });
    await pick(user, 10, 12);
    fireEvent.change(screen.getByLabelText("End time"), {
      target: { value: "00:00" },
    });
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(onChange).toHaveBeenCalledWith([at(10), at(12)]);
  });

  it("keeps a half picked range when the page renders again", async () => {
    const { user } = renderPicker({ withTime: true, commitOnClose: true });
    await pick(user, 10);
    fireEvent.click(screen.getByText("Render again"));
    expect(field()).toHaveTextContent("Mar 10, '26 12:00 AM – ...");
  });

  it("goes back when it closes on a half picked range", async () => {
    const { onChange, user } = renderPicker({
      withTime: true,
      commitOnClose: true,
    });
    await pick(user, 10);
    await user.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(field()).not.toHaveTextContent("Mar 10"));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("clears at once", async () => {
    const { onChange, user } = renderPicker({
      withTime: true,
      commitOnClose: true,
    });
    await pick(user, 10, 12);
    await user.click(screen.getByRole("button", { name: "Done" }));
    const clear = field().parentElement!.querySelector<HTMLElement>(
      ".mantine-InputClearButton-root, .mantine-CloseButton-root",
    )!;
    await user.click(clear);
    expect(onChange).toHaveBeenLastCalledWith([null, null]);
  });
});
