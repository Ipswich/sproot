import { assert } from "chai";
import {
  isNotificationDeliveryStatus,
  NOTIFICATION_DELIVERY_STATUSES,
} from "../NotificationDelivery";

describe("NotificationDelivery.ts", function () {
  it("recognizes each status and rejects anything else", function () {
    for (const status of NOTIFICATION_DELIVERY_STATUSES) {
      assert.isTrue(isNotificationDeliveryStatus(status));
    }
    for (const value of ["sending", "", null, 1]) {
      assert.isFalse(isNotificationDeliveryStatus(value));
    }
  });
});
