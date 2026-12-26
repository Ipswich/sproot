import { expect, it } from "vitest";
import { testOutput } from "../../../../test/outputs";
import { OutputDataTransformer } from "../OutputDataTransformer";

it("keeps the decimals of averages, so that slow changes stay smooth", () => {
  const result = OutputDataTransformer.transform(
    {
      xAxis: { field: "time", values: ["2026-03-20T10:00:00.000Z"] },
      data: [{ id: 4, units: "%", statistics: { avg: [69.23456] } }],
    } as Parameters<typeof OutputDataTransformer.transform>[0],
    [testOutput({ id: 4, name: "Pump" })],
    "avg",
  );
  expect(result?.dataSeries[0]?.["Pump"]).toBe(69.235);
});
