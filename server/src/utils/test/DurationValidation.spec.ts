import { describe, it } from "mocha";
import { assert } from "chai";
import {
  durationToMilliseconds,
  validateDuration,
  VALID_DURATION_UNITS,
} from "../DurationValidation";

describe("DurationValidation", function () {
  describe("validateDuration", function () {
    it("should return valid for '30 days'", function () {
      const result = validateDuration("30 days");
      assert.isTrue(result.valid);
    });

    it("should return valid for '1 hour'", function () {
      const result = validateDuration("1 hour");
      assert.isTrue(result.valid);
    });

    it("should return valid for '2 weeks'", function () {
      const result = validateDuration("2 weeks");
      assert.isTrue(result.valid);
    });

    it("should trim whitespace before validating", function () {
      const result = validateDuration("  30 days  ");
      assert.isTrue(result.valid);
    });

    it("should return invalid for empty string", function () {
      const result = validateDuration("");
      assert.isFalse(result.valid);
      assert.include(result.errors[0], "empty");
    });

    it("should include context in error message for empty string", function () {
      const result = validateDuration("", "sensors.data_retention");
      assert.isFalse(result.valid);
      assert.include(result.errors[0], "sensors.data_retention");
      assert.include(result.errors[0], "empty");
    });

    it("should return invalid for malformed string", function () {
      const result = validateDuration("abc");
      assert.isFalse(result.valid);
      assert.include(result.errors[0], "does not match expected format");
    });

    it("should return invalid for zero amount", function () {
      const result = validateDuration("0 days");
      assert.isFalse(result.valid);
      assert.include(result.errors[0], "must be positive");
      assert.include(result.errors[0], "0");
    });

    it("should return invalid for negative amount", function () {
      const result = validateDuration("-5 days");
      assert.isFalse(result.valid);
      assert.include(result.errors[0], "does not match expected format");
    });

    it("should return invalid for unknown unit", function () {
      const result = validateDuration("30 foobars");
      assert.isFalse(result.valid);
      assert.include(result.errors[0], "Unknown time unit");
      assert.include(result.errors[0], "foobars");
    });

    it("should include context in error message for unknown unit", function () {
      const result = validateDuration("30 foobars", "outputs.data_retention");
      assert.isFalse(result.valid);
      assert.include(result.errors[0], "outputs.data_retention");
    });

    it("should accept all valid units from VALID_DURATION_UNITS", function () {
      for (const unit of VALID_DURATION_UNITS) {
        const result = validateDuration(`1 ${unit}`);
        assert.isTrue(result.valid, `Expected '1 ${unit}' to be valid`);
      }
    });
  });

  describe("durationToMilliseconds", function () {
    it("converts each unit, singular or plural", function () {
      assert.equal(durationToMilliseconds("1 second"), 1_000);
      assert.equal(durationToMilliseconds("10 minutes"), 600_000);
      assert.equal(durationToMilliseconds("5 mins"), 300_000);
      assert.equal(durationToMilliseconds("2 hours"), 7_200_000);
      assert.equal(durationToMilliseconds("1 day"), 86_400_000);
      assert.equal(durationToMilliseconds("1 week"), 604_800_000);
      assert.equal(durationToMilliseconds("1 month"), 2_592_000_000);
      assert.equal(durationToMilliseconds("1 year"), 31_536_000_000);
    });

    it("converts every valid unit", function () {
      for (const unit of VALID_DURATION_UNITS) {
        assert.isNumber(durationToMilliseconds(`1 ${unit}`), unit);
      }
    });

    it("returns null for an invalid duration", function () {
      assert.isNull(durationToMilliseconds("ten minutes"));
      assert.isNull(durationToMilliseconds("0 minutes"));
      assert.isNull(durationToMilliseconds("5 fortnights"));
    });
  });
});
