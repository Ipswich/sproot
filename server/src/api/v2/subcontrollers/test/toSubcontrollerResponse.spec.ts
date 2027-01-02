import { assert } from "chai";
import { Subcontroller } from "../../../../subcontrollers/Subcontroller";
import { toSubcontrollerResponse } from "../toSubcontrollerResponse";

describe("toSubcontrollerResponse", () => {
  it("sends the subcontroller without its keys and hotspot passwords", () => {
    const subcontroller: Subcontroller = {
      id: 1,
      name: "Greenhouse",
      type: "ESP32",
      hostName: "sproot-a1b2c3.local",
      deviceKey: "a".repeat(64),
      pendingDeviceKey: "b".repeat(64),
      hotspotPassword: "hotspot-pass",
      pendingHotspotPassword: "pending-pass",
    };
    assert.deepEqual(toSubcontrollerResponse(subcontroller), {
      id: 1,
      name: "Greenhouse",
      type: "ESP32",
      hostName: "sproot-a1b2c3.local",
    });
  });
});
