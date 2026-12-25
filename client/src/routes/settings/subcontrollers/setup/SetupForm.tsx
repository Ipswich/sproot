import {
  Alert,
  Button,
  Checkbox,
  Group,
  Paper,
  Radio,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import ConfirmDeleteButton from "../../../../components/ConfirmDeleteButton";
import FormButtons from "../../../../components/FormButtons";
import { firmwareManifestQuery } from "../../../../requests/subcontrollers";
import {
  type SetupOptions,
  type WifiDetails,
  wifiDetailsError,
} from "../esp32/runSetup";
import { getWebSerial, type WebSerialPort } from "../esp32/SerialLink";
import DeviceReadSummary from "./DeviceReadSummary";
import { planSetup, type SetupChoices, type SetupTarget } from "./setupPlan";
import { useDeviceRead } from "./useDeviceRead";
import WifiFields from "./WifiFields";

interface SetupFormProps {
  target: SetupTarget | undefined;
  choices: SetupChoices;
  wifi: WifiDetails;
  onChoicesChange: (choices: SetupChoices) => void;
  onWifiChange: (wifi: WifiDetails) => void;
  onSetUp: (
    options: Pick<SetupOptions, "port" | "flash" | "eraseAll" | "wifi">,
  ) => void;
  onReset: (port: WebSerialPort) => void;
}

/** Picks a device and what to do with it. */
export default function SetupForm({
  target,
  choices,
  wifi,
  onChoicesChange,
  onWifiChange,
  onSetUp,
  onReset,
}: SetupFormProps) {
  const [wifiError, setWifiError] = useState<string | null>(null);
  const { deviceRead, selectDeviceAsync } = useDeviceRead();
  const firmwareVersion = useQuery(firmwareManifestQuery).data?.version;
  const plan = planSetup(deviceRead, choices, firmwareVersion, target);
  const { port, flash, entersWifi } = plan;
  const canFlash = port !== null;
  const isReading = deviceRead.kind === "reading";
  const savedSsid =
    deviceRead.kind === "read" ? deviceRead.identity.ssid : undefined;

  const choose = (changes: Partial<SetupChoices>) =>
    onChoicesChange({ ...choices, ...changes });

  const submit = () => {
    const error = entersWifi
      ? wifiDetailsError(wifi.ssid, wifi.password)
      : null;
    setWifiError(error);
    if (error || !port) {
      return;
    }
    onSetUp({
      port,
      flash,
      eraseAll: choices.eraseAll,
      wifi: entersWifi ? { keep: false, ...wifi } : { keep: true },
    });
  };

  return (
    <>
      <Text size="sm" c="dimmed">
        To initialize the Sproot firmware, connect your ESP32 to this computer
        with a USB cable, click "Select device", then click "Flash".
      </Text>
      <Paper withBorder radius="md" p="md">
        <Stack gap="sm">
          <Group justify="space-between" wrap="nowrap" align="flex-start">
            <DeviceReadSummary
              deviceRead={deviceRead}
              expectedHostName={target?.hostName}
            />
            <Button
              variant="light"
              size="xs"
              disabled={!getWebSerial() || isReading}
              loading={isReading}
              onClick={selectDeviceAsync}
            >
              Select device
            </Button>
          </Group>
          <Radio.Group
            label="Wi-Fi"
            value={entersWifi ? "new" : "keep"}
            onChange={(wifiMode) =>
              choose({ wifiMode: wifiMode === "new" ? "new" : "keep" })
            }
          >
            <Stack gap="xs" mt="xs">
              <Radio
                value="keep"
                label={
                  savedSsid
                    ? `Keep the device's saved Wi-Fi credentials (${savedSsid})`
                    : "Keep the device's saved Wi-Fi credentials"
                }
                disabled={!canFlash || choices.eraseAll || plan.hasNoSavedWifi}
              />
              <Radio
                value="new"
                label="Enter new Wi-Fi credentials"
                disabled={!canFlash}
              />
            </Stack>
          </Radio.Group>
          {entersWifi ? (
            <WifiFields
              wifi={wifi}
              disabled={!canFlash}
              onChange={onWifiChange}
            />
          ) : null}
          {target ? null : (
            <TextInput
              disabled={!canFlash}
              label="Name"
              description="Optional. Defaults to the device's host name. Ignored when the device is already in Sproot."
              maxLength={64}
              value={choices.name}
              onChange={(event) => choose({ name: event.currentTarget.value })}
            />
          )}
        </Stack>
      </Paper>
      <Paper withBorder radius="md" p="md">
        <Stack gap="sm">
          <Checkbox
            label="Factory reset (erase everything)"
            description="Erases the whole flash, including existing firmware and the saved Wi-Fi credentials, then flashes the firmware."
            disabled={!canFlash}
            checked={choices.eraseAll}
            onChange={(event) =>
              choose({ eraseAll: event.currentTarget.checked })
            }
          />
          <Checkbox
            label="Flash firmware"
            description={
              plan.isUpToDate
                ? `The device already runs this Sproot's firmware, ${firmwareVersion}.`
                : "Needed for a new board, or one running older firmware. Keeps the device's saved settings."
            }
            disabled={
              !canFlash ||
              choices.eraseAll ||
              plan.needsFlash ||
              plan.isUpToDate
            }
            checked={flash}
            onChange={(event) => choose({ flash: event.currentTarget.checked })}
          />
        </Stack>
      </Paper>
      {wifiError ? <Alert color="red">{wifiError}</Alert> : null}
      <FormButtons
        negative={
          <ConfirmDeleteButton
            disabled={!plan.canReset}
            confirmLabel="Confirm erase"
            buttonProps={{ variant: "light" }}
            onConfirm={() => {
              if (port) {
                onReset(port);
              }
            }}
          >
            Erase Wi-Fi and key
          </ConfirmDeleteButton>
        }
        positive={
          <Button
            variant="light"
            disabled={!canFlash || plan.isWrongBoard}
            onClick={submit}
          >
            {flash ? "Flash" : "Configure"}
          </Button>
        }
      />
    </>
  );
}
