import { PasswordInput, TextInput } from "@mantine/core";
import type { WifiDetails } from "../esp32/runSetup";

interface WifiFieldsProps {
  wifi: WifiDetails;
  disabled?: boolean;
  onChange: (wifi: WifiDetails) => void;
}

export default function WifiFields({
  wifi,
  disabled = false,
  onChange,
}: WifiFieldsProps) {
  return (
    <>
      <TextInput
        label="Wi-Fi network"
        description="The network Sproot is on. ESP32s only join 2.4 GHz networks."
        required
        autoComplete="off"
        disabled={disabled}
        value={wifi.ssid}
        onChange={(event) =>
          onChange({ ...wifi, ssid: event.currentTarget.value })
        }
      />
      <PasswordInput
        label="Wi-Fi password"
        description="Leave empty for an open network."
        autoComplete="off"
        disabled={disabled}
        value={wifi.password}
        onChange={(event) =>
          onChange({ ...wifi, password: event.currentTarget.value })
        }
      />
    </>
  );
}
