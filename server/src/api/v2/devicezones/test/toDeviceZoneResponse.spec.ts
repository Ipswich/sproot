import { assert } from "chai";
import { toDeviceZoneResponse } from "../toDeviceZoneResponse";

describe("toDeviceZoneResponse", () => {
  it("sends the zone without properties that are not part of the API", () => {
    const row = { id: 1, name: "Living Room", internal: true };
    assert.deepEqual(toDeviceZoneResponse(row), { id: 1, name: "Living Room" });
  });
});
