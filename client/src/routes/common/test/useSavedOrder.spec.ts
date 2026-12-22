import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useSavedOrder } from "../useSavedOrder";

const ITEMS = [{ id: 1 }, { id: 2 }, { id: 3 }];

function renderOrder(items = ITEMS) {
  const { result, rerender } = renderHook(
    ({ key, items }) => useSavedOrder(key, items),
    { initialProps: { key: "order", items } },
  );
  return {
    ids: () => result.current[0].map(({ id }) => id),
    move: (movedId: number, targetId: number) =>
      act(() => result.current[1](movedId, targetId)),
    rerender,
  };
}

describe("useSavedOrder", () => {
  it("moves an item and saves the order", () => {
    const { ids, move } = renderOrder();
    move(3, 1);
    expect(ids()).toEqual([3, 1, 2]);
    expect(renderOrder().ids()).toEqual([3, 1, 2]);
  });

  it("puts new items last and passes over missing ones", () => {
    localStorage.setItem("order", '[{"id":9},{"id":3},{"id":2}]');
    expect(renderOrder().ids()).toEqual([3, 2, 1]);
  });

  it("reads the order of another key when the key changes", () => {
    localStorage.setItem("other", '[{"id":2}]');
    const { ids, rerender } = renderOrder();
    rerender({ key: "other", items: ITEMS });
    expect(ids()).toEqual([2, 1, 3]);
  });

  it.each(["not json", "5", "[null, {}]"])(
    "keeps the given order when the saved one is %j",
    (stored) => {
      localStorage.setItem("order", stored);
      expect(renderOrder().ids()).toEqual([1, 2, 3]);
    },
  );
});
