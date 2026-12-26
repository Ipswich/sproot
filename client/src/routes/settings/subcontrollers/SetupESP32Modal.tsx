import { Alert, Button, Code, Group, Loader, Stack, Text } from "@mantine/core";
import { type Dispatch, type SetStateAction, useState } from "react";
import CopyIconButton from "../../../components/CopyIconButton";
import FormModal from "../../../components/FormModal";
import FormButtons from "../../../components/FormButtons";
import type { WifiDetails } from "./esp32/runSetup";
import { getWebSerial } from "./esp32/SerialLink";
import SetupForm from "./setup/SetupForm";
import SetupLog from "./setup/SetupLog";
import SetupSteps from "./setup/SetupSteps";
import type { SetupChoices, SetupTarget } from "./setup/setupPlan";
import { useESP32Setup } from "./setup/useESP32Setup";
import WifiPrompt from "./setup/WifiPrompt";

interface SetupESP32ModalProps {
  opened: boolean;
  onClose: () => void;
  target?: SetupTarget | undefined;
  /** Ticks "Flash firmware" when the modal opens. */
  flashByDefault: boolean;
}

export default function SetupESP32Modal({
  opened,
  onClose,
  target,
  flashByDefault,
}: SetupESP32ModalProps) {
  const [isRunning, setIsRunning] = useState(false);
  /** Kept while the dialog is closed, so that several devices can be set up for one network. */
  const [wifi, setWifi] = useState<WifiDetails>({ ssid: "", password: "" });

  return (
    <FormModal
      opened={opened}
      onClose={onClose}
      withCloseButton={!isRunning}
      closeOnClickOutside={!isRunning}
      closeOnEscape={!isRunning}
      title={
        target ? `Set up ${target.name} over USB` : "Set up an ESP32 over USB"
      }
    >
      <SetupESP32
        target={target}
        flashByDefault={flashByDefault}
        wifi={wifi}
        onWifiChange={setWifi}
        onRunningChange={setIsRunning}
        onClose={onClose}
      />
    </FormModal>
  );
}

interface SetupESP32Props {
  target: SetupTarget | undefined;
  flashByDefault: boolean;
  wifi: WifiDetails;
  onWifiChange: Dispatch<SetStateAction<WifiDetails>>;
  onRunningChange: (isRunning: boolean) => void;
  onClose: () => void;
}

function SetupESP32({
  target,
  flashByDefault,
  wifi,
  onWifiChange,
  onRunningChange,
  onClose,
}: SetupESP32Props) {
  const setup = useESP32Setup();
  const { phase, progress, log, wifiPrompt } = setup;
  const [choices, setChoices] = useState<SetupChoices>({
    wifiMode: "keep",
    name: "",
    flash: flashByDefault,
    eraseAll: false,
  });
  const isSettingUp = phase.kind === "running" && phase.action === "setup";
  const showsSteps =
    isSettingUp ||
    phase.kind === "succeeded" ||
    (phase.kind === "failed" && progress.step !== null);

  const runAsync = async (action: () => Promise<unknown>) => {
    onRunningChange(true);
    try {
      await action();
    } finally {
      onRunningChange(false);
    }
  };

  const goBack = () => {
    const wasFlashed =
      phase.kind === "failed" &&
      phase.action === "setup" &&
      progress.flash &&
      phase.error.step !== "flash" &&
      phase.error.step !== "port";
    if (wasFlashed) {
      setChoices({ ...choices, flash: false, eraseAll: false });
    }
    setup.backToForm();
  };

  return (
    <Stack gap="md">
      {getWebSerial() ? null : (
        <Alert color="red" title="This browser can't use USB devices">
          Setting up an ESP32 needs Web Serial, which Chrome and Edge on a
          computer support. The page must also be served over HTTPS or from
          localhost.
        </Alert>
      )}

      {phase.kind === "form" ? (
        <SetupForm
          target={target}
          choices={choices}
          wifi={wifi}
          onChoicesChange={setChoices}
          onWifiChange={onWifiChange}
          onSetUp={(options) =>
            runAsync(async () => {
              const name = choices.name.trim();
              const isSetUp = await setup.startSetupAsync({
                ...options,
                ...(!target && name ? { name } : {}),
                ...(target ? { expectedHostName: target.hostName } : {}),
              });
              if (isSetUp) {
                onWifiChange((current) => ({ ...current, password: "" }));
              }
            })
          }
          onReset={(port) => runAsync(() => setup.startResetAsync(port))}
        />
      ) : null}

      {showsSteps ? (
        <SetupSteps
          progress={progress}
          outcome={phase.kind === "running" ? null : phase.kind}
        />
      ) : null}

      {wifiPrompt && isSettingUp ? (
        <WifiPrompt
          identity={wifiPrompt.identity}
          wifi={wifi}
          onChange={onWifiChange}
          onAnswer={wifiPrompt.answer}
        />
      ) : null}

      {phase.kind === "running" && phase.action === "reset" ? (
        <Group gap="sm">
          <Loader size="sm" />
          <Text size="sm">Erasing the Wi-Fi and key…</Text>
        </Group>
      ) : null}

      {phase.kind === "failed" ? (
        <Alert
          color="red"
          title={phase.action === "reset" ? "Erase failed" : "Setup stopped"}
        >
          <Stack gap="xs">
            <Text size="sm">{phase.error.message}</Text>
            {phase.error.hint ? (
              <Text size="sm">{phase.error.hint}</Text>
            ) : null}
          </Stack>
        </Alert>
      ) : null}

      {phase.kind === "succeeded" ? (
        <Alert color="green" title="The device is connected">
          <Stack gap="xs">
            <Text size="sm">
              {phase.result.hostName} is adopted and connected. You can unplug
              it from this computer and power it where it will live.
            </Text>
            <Text size="sm">
              If it can't join Wi-Fi, it opens a setup hotspot protected by this
              password. You can also find it later in the device's settings.
            </Text>
            <Group gap="xs">
              <Code>{phase.result.apPassword}</Code>
              <CopyIconButton
                value={phase.result.apPassword}
                label="Copy hotspot password"
              />
            </Group>
          </Stack>
        </Alert>
      ) : null}

      {phase.kind === "reset" ? (
        <Alert color="green" title="The device was reset">
          Its Wi-Fi credentials, key and hotspot password are cleared, and it
          has restarted into an open setup hotspot. To remove it from Sproot as
          well, delete it from the subcontroller list.
        </Alert>
      ) : null}

      {log.length > 0 ? <SetupLog lines={log} /> : null}

      {isSettingUp && progress.step !== "flash" ? (
        <FormButtons
          negative={
            <Button
              variant="light"
              color="gray"
              onClick={setup.cancel}
              disabled={
                progress.step === "adopt" || progress.step === "provision"
              }
            >
              Cancel
            </Button>
          }
        />
      ) : null}

      {phase.kind === "failed" || phase.kind === "reset" ? (
        <FormButtons
          negative={
            <Button variant="light" color="gray" onClick={onClose}>
              Close
            </Button>
          }
          positive={
            <Button variant="light" onClick={goBack}>
              Back to setup
            </Button>
          }
        />
      ) : null}

      {phase.kind === "succeeded" ? (
        <FormButtons
          positive={
            <Button variant="light" onClick={onClose}>
              Done
            </Button>
          }
        />
      ) : null}
    </Stack>
  );
}
