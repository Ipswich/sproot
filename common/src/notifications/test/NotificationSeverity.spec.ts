import { assert } from "chai";
import {
  isNotificationSeverity,
  meetsMinimumSeverity,
  NOTIFICATION_SEVERITY_VALUES,
} from "../NotificationSeverity";

describe("NotificationSeverity.ts", function () {
  it("recognizes each severity", function () {
    for (const severity of NOTIFICATION_SEVERITY_VALUES) {
      assert.isTrue(isNotificationSeverity(severity));
    }
  });

  it("rejects anything else", function () {
    for (const value of ["critical", "INFO", "", null, undefined, 1]) {
      assert.isFalse(isNotificationSeverity(value));
    }
  });

  it("orders severities from info to failure for minimums", function () {
    assert.isTrue(meetsMinimumSeverity("failure", "warning"));
    assert.isTrue(meetsMinimumSeverity("warning", "warning"));
    assert.isFalse(meetsMinimumSeverity("success", "warning"));
    assert.isTrue(meetsMinimumSeverity("success", "info"));
    assert.isFalse(meetsMinimumSeverity("info", "success"));
  });
});
