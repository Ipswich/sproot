import { describe, expect, it } from "vitest";
import { itemsInOpenZones } from "../groupByDeviceZone";

const BENCH = { id: 1, deviceZoneId: 1 };
const SHELF = { id: 2, deviceZoneId: 2 };
const LOOSE = { id: 3, deviceZoneId: null };

describe("itemsInOpenZones", () => {
  it("leaves out the items of closed zones", () => {
    expect(itemsInOpenZones([BENCH, SHELF, LOOSE], ["1"])).toEqual([
      SHELF,
      LOOSE,
    ]);
  });

  it("treats items without a zone as a zone of their own", () => {
    expect(itemsInOpenZones([BENCH, LOOSE], ["-1"])).toEqual([BENCH]);
  });

  it("can leave out every zone when there are several", () => {
    expect(itemsInOpenZones([BENCH, SHELF], ["1", "2"])).toEqual([]);
  });

  it("ignores that the only zone is closed", () => {
    expect(itemsInOpenZones([BENCH], ["1"])).toEqual([BENCH]);
    expect(itemsInOpenZones([LOOSE], ["-1"])).toEqual([LOOSE]);
  });

  it("is empty without items", () => {
    expect(itemsInOpenZones([], ["1"])).toEqual([]);
  });
});
