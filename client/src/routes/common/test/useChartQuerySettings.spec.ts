import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { useChartQuerySettings } from "../useChartQuerySettings";

const renderSettings = (prefix = "outputChart") =>
  renderHook(() => useChartQuerySettings(prefix)).result;

it("starts with the last day, averaged", () => {
  expect(renderSettings().current).toMatchObject({
    chartInterval: "24",
    customTimeRange: null,
    aggregate: "avg",
    downsampleSelection: "auto",
    percentile: 95,
  });
});

it("remembers the settings of each kind of chart", () => {
  const settings = renderSettings();
  act(() => {
    settings.current.controlProps.onChartIntervalChange("72");
    settings.current.controlProps.onAggregateChange("max");
    settings.current.controlProps.onDownsampleChange("1h");
    settings.current.controlProps.onPercentileChange(50);
  });

  const changed = {
    chartInterval: "72",
    aggregate: "max",
    downsampleSelection: "1h",
    percentile: 50,
  };
  expect(settings.current).toMatchObject(changed);
  expect(renderSettings().current).toMatchObject(changed);
  expect(renderSettings("sensorChart").current.chartInterval).toBe("24");
});

it("uses the custom range only while it is turned on", () => {
  const settings = renderSettings();
  const range = { start: new Date(0), end: new Date(1) };
  act(() => settings.current.controlProps.onCustomRangeChange(range));
  expect(settings.current.customTimeRange).toBeNull();

  act(() => settings.current.controlProps.onUseCustomRangeChange(true));
  expect(settings.current.customTimeRange).toEqual(range);
});
