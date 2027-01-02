import { assert } from "chai";
import { SubcontrollerNotFoundError } from "../ISubcontrollersRepository";
import { toSubcontrollerNotFoundError } from "../toSubcontrollerNotFoundError";

describe("toSubcontrollerNotFoundError.ts tests", () => {
  const databaseError = (code: string, constraint?: string) =>
    Object.assign(new Error("DB Error"), { code, constraint });

  for (const constraint of [
    "sensors_subcontroller_id_foreign",
    "outputs_subcontroller_id_foreign",
  ]) {
    it(`converts a violation of ${constraint}`, () => {
      const error = toSubcontrollerNotFoundError(databaseError("23503", constraint), 9);

      assert.instanceOf(error, SubcontrollerNotFoundError);
      assert.equal(error.message, "Subcontroller with ID 9 not found.");
    });
  }

  for (const { name, error } of [
    {
      name: "a violation of another foreign key",
      error: databaseError("23503", "sensors_devicezoneid_foreign"),
    },
    { name: "another database error", error: databaseError("40P01") },
    { name: "a failed connection", error: new Error("connect ECONNREFUSED") },
  ]) {
    it(`returns ${name} unchanged`, () => {
      assert.strictEqual(toSubcontrollerNotFoundError(error, 9), error);
    });
  }
});
