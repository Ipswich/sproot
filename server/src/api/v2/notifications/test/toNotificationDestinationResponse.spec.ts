import { assert } from "chai";
import { SDBNotificationDestination } from "@sproot/common/database/SDBNotificationDestination";
import { toNotificationDestinationResponse } from "../toNotificationDestinationResponse";

describe("toNotificationDestinationResponse", () => {
  const destination: SDBNotificationDestination = {
    id: 1,
    name: "Phone",
    appriseUrl: "pover://user@token",
    scheme: "pover",
    minSeverity: "info",
    maxPerHour: 20,
    maxBodyLength: null,
    enabled: true,
  };

  it("masks the URL and reports ok when it was decrypted", () => {
    assert.deepEqual(toNotificationDestinationResponse(destination), {
      id: 1,
      name: "Phone",
      scheme: "pover",
      maskedUrl: "pover://•••",
      minSeverity: "info",
      maxPerHour: 20,
      maxBodyLength: null,
      enabled: true,
      status: "ok",
    });
  });

  it("reports needs_reentry when the URL could not be decrypted", () => {
    const unreadable = { ...destination, appriseUrl: null };
    assert.equal(toNotificationDestinationResponse(unreadable).status, "needs_reentry");
  });
});
