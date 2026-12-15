import { assert } from "chai";
import { outputLogFields } from "../OutputBase";

describe("outputLogFields", () => {
  it("identifies the output, its address, pin and subcontroller", () => {
    const fields = outputLogFields({
      id: 9,
      model: "ESP32_PCA9685",
      address: "0x40",
      pin: "3",
      subcontrollerId: 2,
    });

    assert.deepEqual(fields, {
      "sproot.output.id": 9,
      "sproot.output.model": "ESP32_PCA9685",
      "sproot.output.address": "0x40",
      "sproot.output.pin": "3",
      "sproot.subcontroller.id": 2,
    });
  });

  it("leaves out an empty address and pin and a missing subcontroller", () => {
    const fields = outputLogFields({
      id: 5,
      model: "OUTPUT_GROUP",
      address: "",
      pin: "",
      subcontrollerId: null,
    });

    assert.deepEqual(fields, { "sproot.output.id": 5, "sproot.output.model": "OUTPUT_GROUP" });
  });
});
