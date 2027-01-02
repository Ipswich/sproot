import { assert } from "chai";
import { ISensorBase } from "../../../../sensors/base/ISensorBase";
import { toSensorResponse } from "../toSensorResponse";

describe("toSensorResponse", () => {
  const sensor: ISensorBase = {
    id: 1,
    name: "Bench",
    model: "ESP32_ADS1115",
    subcontrollerId: 2,
    address: "0x48",
    pin: "1",
    color: "#ff0000",
    deviceZoneId: 3,
    lowCalibrationPoint: 12000,
    highCalibrationPoint: 23000,
    lastReading: { voltage: 3.3 },
    lastReadingTime: new Date("2026-05-10T12:00:00Z"),
    units: { voltage: "V" },
  };

  it("sends the time of the last reading as text", () => {
    assert.deepEqual(toSensorResponse(sensor), {
      ...sensor,
      address: "0x48",
      lastReading: { voltage: "3.300" },
      lastReadingTime: "2026-05-10T12:00:00.000Z",
    });
  });

  it("sends readings as text with three decimals, and leaves out missing ones", () => {
    const response = toSensorResponse({
      ...sensor,
      lastReading: { moisture: 45.6789123, voltage: 0, temperature: undefined },
    });

    assert.deepEqual(JSON.parse(JSON.stringify(response.lastReading)), {
      moisture: "45.679",
      voltage: "0.000",
    });
  });

  it("sends null for a sensor without a reading", () => {
    const response = toSensorResponse({ ...sensor, lastReading: {}, lastReadingTime: null });

    assert.deepEqual(response.lastReading, {});
    assert.isNull(response.lastReadingTime);
  });

  it("leaves out properties that are not part of the API", () => {
    const response = toSensorResponse({ ...sensor, internal: true } as ISensorBase);

    assert.notProperty(response, "internal");
  });
});
