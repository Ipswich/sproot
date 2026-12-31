import { assert } from "chai";
import { meetsMinimumSeverity } from "../NotificationSeverity";

describe("NotificationSeverity.ts", function () {
  it("orders severities from info to failure for minimums", function () {
    assert.isTrue(meetsMinimumSeverity("failure", "warning"));
    assert.isTrue(meetsMinimumSeverity("warning", "warning"));
    assert.isFalse(meetsMinimumSeverity("success", "warning"));
    assert.isTrue(meetsMinimumSeverity("success", "info"));
    assert.isFalse(meetsMinimumSeverity("info", "success"));
  });
});
