import { assert } from "chai";
import { DeviceZoneNotFoundError } from "../IDeviceZonesRepository";
import { toDeviceZoneNotFoundError } from "../toDeviceZoneNotFoundError";

describe("toDeviceZoneNotFoundError.ts tests", () => {
  const databaseError = (code: string, constraint?: string) =>
    Object.assign(new Error("DB Error"), { code, constraint });

  for (const constraint of ["sensors_devicezoneid_foreign", "outputs_devicezoneid_foreign"]) {
    it(`converts a violation of ${constraint}`, () => {
      const error = toDeviceZoneNotFoundError(databaseError("23503", constraint), 9);

      assert.instanceOf(error, DeviceZoneNotFoundError);
      assert.equal(error.message, "Device zone with ID 9 not found.");
    });
  }

  for (const { name, error } of [
    {
      name: "a violation of another foreign key",
      error: databaseError("23503", "sensors_subcontroller_id_foreign"),
    },
    { name: "another database error", error: databaseError("40P01") },
    { name: "a failed connection", error: new Error("connect ECONNREFUSED") },
  ]) {
    it(`returns ${name} unchanged`, () => {
      assert.strictEqual(toDeviceZoneNotFoundError(error, 9), error);
    });
  }
});
