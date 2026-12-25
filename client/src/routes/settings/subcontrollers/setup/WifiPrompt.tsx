import { Alert, Button, Paper, Stack, Text } from "@mantine/core";
import { useState } from "react";
import FormButtons from "../../../../components/FormButtons";
import {
  type DeviceIdentity,
  type WifiDetails,
  wifiDetailsError,
} from "../esp32/runSetup";
import WifiFields from "./WifiFields";

interface WifiPromptProps {
  identity: DeviceIdentity;
  wifi: WifiDetails;
  onChange: (wifi: WifiDetails) => void;
  onAnswer: (wifi: WifiDetails) => void;
}

/** Asks for the network of a device that turned out to have none saved. */
export default function WifiPrompt({
  identity,
  wifi,
  onChange,
  onAnswer,
}: WifiPromptProps) {
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    const wifiError = wifiDetailsError(wifi.ssid, wifi.password);
    setError(wifiError);
    if (!wifiError) {
      onAnswer(wifi);
    }
  };

  return (
    <Paper withBorder radius="md" p="md">
      <Stack gap="sm">
        <Text fw={600}>Wi-Fi credentials needed</Text>
        <Text size="sm" c="dimmed">
          {identity.ssid === undefined
            ? "This device's firmware doesn't report its saved Wi-Fi credentials, so enter the network it should join."
            : "This device has no saved Wi-Fi credentials. Enter the network it should join."}
        </Text>
        <WifiFields wifi={wifi} onChange={onChange} />
        {error ? <Alert color="red">{error}</Alert> : null}
        <FormButtons positive={<Button onClick={submit}>Continue</Button>} />
      </Stack>
    </Paper>
  );
}
