import { Stack, Text } from "@mantine/core";
import { PROTOCOL_VERSION } from "@sproot/common/esp32/Protocol";
import { sameHostName } from "../esp32/runSetup";
import type { DeviceRead } from "./setupPlan";

/** Shows what Select device found. */
export default function DeviceReadSummary({
  deviceRead,
  expectedHostName,
}: {
  deviceRead: DeviceRead;
  expectedHostName: string | undefined;
}) {
  switch (deviceRead.kind) {
    case "idle":
      return null;
    case "reading":
      return (
        <Text size="sm" c="dimmed">
          {deviceRead.notice ?? "Reading the device…"}
        </Text>
      );
    case "failed":
      return (
        <Stack gap={2}>
          <Text size="sm" c="red">
            {deviceRead.error.message}
          </Text>
          <Text size="xs" c="dimmed">
            {deviceRead.error.step === "port"
              ? (deviceRead.error.hint ?? "Select the device again.")
              : "It may be new or running older firmware. Flash installs the firmware from this Sproot."}
          </Text>
        </Stack>
      );
    case "read": {
      const { identity } = deviceRead;
      const outdated = identity.protocol !== PROTOCOL_VERSION;
      const wrongBoard =
        expectedHostName !== undefined &&
        !sameHostName(identity.hostName, expectedHostName);
      return (
        <Stack gap={2}>
          <Text size="sm">
            {identity.hostName.replace(/\.local$/i, "")}, firmware{" "}
            {identity.version}
          </Text>
          <Text size="sm" c="dimmed">
            {identity.ssid === undefined
              ? "Its firmware doesn't report saved Wi-Fi credentials."
              : identity.ssid
                ? `Saved Wi-Fi network: ${identity.ssid}`
                : "No saved Wi-Fi credentials."}
          </Text>
          {outdated && (
            <Text size="sm" c="orange">
              Its firmware doesn't match this Sproot, so it needs flashing.
            </Text>
          )}
          {wrongBoard && (
            <Text size="sm" c="red">
              This is not {expectedHostName.replace(/\.local$/i, "")}.
            </Text>
          )}
        </Stack>
      );
    }
  }
}
