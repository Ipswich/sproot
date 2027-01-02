import { assert } from "chai";
import { isBetweenMonthDate } from "../isBetweenMonthDate";

describe("isBetweenMonthDate", () => {
  it("should return true if now is on or between the start month/day and end month/day", () => {
    const now = new Date();
    now.setDate(28);
    now.setMonth(1);
    assert.isFalse(isBetweenMonthDate(3, 1, 12, 31, now));

    // On start date
    now.setMonth(2);
    now.setDate(1);
    assert.isTrue(isBetweenMonthDate(3, 1, 12, 31, now));

    // Between start and end date
    now.setMonth(5);
    now.setDate(15);
    assert.isTrue(isBetweenMonthDate(3, 1, 12, 31, now));

    // On end date
    now.setMonth(11);
    now.setDate(31);
    assert.isTrue(isBetweenMonthDate(3, 1, 12, 31, now));
  });

  it("should handle leap years appropriately", () => {
    const now = new Date();
    now.setDate(28);
    now.setMonth(1);
    assert.isTrue(isBetweenMonthDate(2, 28, 3, 1, now));

    now.setDate(29);
    assert.isTrue(isBetweenMonthDate(2, 28, 3, 1, now));

    now.setDate(30);
    assert.isFalse(isBetweenMonthDate(2, 28, 3, 1, now));
  });

  it("should handle wrapping conditions appropriately", () => {
    const now = new Date();
    now.setMonth(9);
    now.setDate(14);
    assert.isFalse(isBetweenMonthDate(10, 15, 2, 20, now));

    now.setMonth(9);
    now.setDate(15);
    assert.isTrue(isBetweenMonthDate(10, 15, 2, 20, now));

    now.setMonth(0);
    now.setDate(1);
    assert.isTrue(isBetweenMonthDate(10, 15, 2, 20, now));

    now.setMonth(1);
    now.setDate(20);
    assert.isTrue(isBetweenMonthDate(10, 15, 2, 20, now));

    now.setMonth(1);
    now.setDate(21);
    assert.isFalse(isBetweenMonthDate(10, 15, 2, 20, now));
  });
});
