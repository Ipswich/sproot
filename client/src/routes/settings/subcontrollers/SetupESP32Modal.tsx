import { Fragment, useEffect, useRef, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Code,
  CopyButton,
  Group,
  Loader,
  Modal,
  Paper,
  PasswordInput,
  Progress,
  Radio,
  ScrollArea,
  Stack,
  Text,
  TextInput,
  ThemeIcon,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { useQueryClient } from "@tanstack/react-query";
import { IconCheck, IconCircle, IconCopy, IconX } from "@tabler/icons-react";
import { ConnectionStatus } from "@sproot/common/esp32/ConnectionStatus";
import { getWebSerial, WebSerialPort } from "./esp32/SerialLink";
import {
  DeviceIdentity,
  resetDeviceAsync,
  runSetupAsync,
  SETUP_STEP_LABELS,
  SETUP_STEPS,
  SetupCancelled,
  SetupError,
  SetupResult,
  SetupStep,
  WifiDetails,
  wifiDetailsError,
} from "./esp32/runSetup";
import { CONNECTION_STATE_PRESENTATION } from "./esp32/connectionStates";

/** A subcontroller Sproot already knows, when setting it up again. */
export interface SetupTarget {
  id: number;
  name: string;
  hostName: string;
}

interface SetupESP32ModalProps {
  opened: boolean;
  onClose: () => void;
  target?: SetupTarget | undefined;
  /** Ticks "Flash the firmware first" when the modal opens. */
  flashByDefault: boolean;
  onAdopted: () => void;
}

type Phase =
  | { kind: "form" }
  | { kind: "running"; action: "setup" | "reset" }
  | { kind: "succeeded"; result: SetupResult }
  | { kind: "reset" }
  | { kind: "failed"; action: "setup" | "reset"; error: SetupError };

interface LogLine {
  time: string;
  text: string;
}

const MAX_LOG_LINES = 500;

export default function SetupESP32Modal({
  opened,
  onClose,
  target,
  flashByDefault,
  onAdopted,
}: SetupESP32ModalProps) {
  const isMobile = useMediaQuery("(max-width: 48em)");
  const queryClient = useQueryClient();
  const webSerial = getWebSerial();

  const [wifiMode, setWifiMode] = useState<"keep" | "new">("keep");
  const [ssid, setSsid] = useState("");
  const [password, setPassword] = useState("");
  const [wifiPrompt, setWifiPrompt] = useState<DeviceIdentity | null>(null);
  const [wifiPromptError, setWifiPromptError] = useState<string | null>(null);
  const wifiAnswerRef = useRef<((details: WifiDetails) => void) | null>(null);
  const [name, setName] = useState("");
  const [flash, setFlash] = useState(flashByDefault);
  const [eraseAll, setEraseAll] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const [phase, setPhase] = useState<Phase>({ kind: "form" });
  const [step, setStep] = useState<SetupStep | null>(null);
  const [skippedFlash, setSkippedFlash] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [flashProgress, setFlashProgress] = useState(0);
  const [identity, setIdentity] = useState<DeviceIdentity | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<
    ConnectionStatus | undefined
  >(undefined);
  const [log, setLog] = useState<LogLine[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const logViewport = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (opened) {
      setFlash(flashByDefault);
      setEraseAll(false);
      setWifiMode("keep");
      setPhase({ kind: "form" });
      setStep(null);
      setLog([]);
      setFormError(null);
      setConfirmReset(false);
    }
  }, [opened, flashByDefault]);

  useEffect(() => {
    logViewport.current?.scrollTo({ top: logViewport.current.scrollHeight });
  }, [log]);

  const running = phase.kind === "running";

  function appendLog(text: string) {
    setLog((lines) => [
      ...lines.slice(-(MAX_LOG_LINES - 1)),
      { time: new Date().toLocaleTimeString(), text },
    ]);
  }

  function resetProgress() {
    setStep(null);
    setNotice(null);
    setFlashProgress(0);
    setIdentity(null);
    setConnectionStatus(undefined);
    setLog([]);
  }

  /** Asks the browser for a port; null when the user closes the port picker. */
  async function choosePortAsync(): Promise<WebSerialPort | null> {
    if (!webSerial) {
      return null;
    }
    try {
      return await webSerial.requestPort();
    } catch (error) {
      if ((error as Error).name === "NotFoundError") {
        return null;
      }
      throw error;
    }
  }

  const entersWifi = wifiMode === "new" || (flash && eraseAll);

  /** Pauses setup until the user enters Wi-Fi details for a device that has none saved. */
  function askForWifiAsync(
    identity: DeviceIdentity,
    signal: AbortSignal,
  ): Promise<WifiDetails> {
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        wifiAnswerRef.current = null;
        setWifiPrompt(null);
        reject(new SetupCancelled());
      };
      signal.addEventListener("abort", onAbort, { once: true });
      wifiAnswerRef.current = (details) => {
        signal.removeEventListener("abort", onAbort);
        wifiAnswerRef.current = null;
        setWifiPrompt(null);
        resolve(details);
      };
      setWifiPromptError(null);
      setWifiPrompt(identity);
    });
  }

  function submitWifiPrompt() {
    const wifiError = wifiDetailsError(ssid, password);
    if (wifiError) {
      setWifiPromptError(wifiError);
      return;
    }
    wifiAnswerRef.current?.({ ssid, password });
  }

  async function startSetupAsync() {
    const wifiError = entersWifi ? wifiDetailsError(ssid, password) : null;
    if (wifiError) {
      setFormError(wifiError);
      return;
    }
    setFormError(null);
    const port = await choosePortAsync();
    if (!port) {
      return;
    }

    resetProgress();
    setSkippedFlash(!flash);
    const abort = new AbortController();
    abortRef.current = abort;
    setPhase({ kind: "running", action: "setup" });
    try {
      const result = await runSetupAsync({
        port,
        flash,
        eraseAll: flash && eraseAll,
        wifi: entersWifi ? { keep: false, ssid, password } : { keep: true },
        askForWifi: (identity) => askForWifiAsync(identity, abort.signal),
        ...(!target && name.trim() ? { name: name.trim() } : {}),
        ...(target ? { expectedHostName: target.hostName } : {}),
        signal: abort.signal,
        onStep: setStep,
        onNotice: setNotice,
        onLog: appendLog,
        onFlashProgress: setFlashProgress,
        onIdentity: setIdentity,
        onConnectionStatus: setConnectionStatus,
      });
      setPhase({ kind: "succeeded", result });
      setPassword("");
    } catch (error) {
      if (error instanceof SetupCancelled) {
        setPhase({ kind: "form" });
        return;
      }
      setPhase({
        kind: "failed",
        action: "setup",
        error:
          error instanceof SetupError
            ? error
            : new SetupError("port", (error as Error).message),
      });
    } finally {
      abortRef.current = null;
      setNotice(null);
      queryClient.invalidateQueries({ queryKey: ["subcontrollers"] });
      queryClient.invalidateQueries({
        queryKey: ["subcontroller-connection-status"],
      });
      queryClient.invalidateQueries({
        queryKey: ["subcontroller-hotspot-password"],
      });
      onAdopted();
    }
  }

  async function startResetAsync() {
    setConfirmReset(false);
    const port = await choosePortAsync();
    if (!port) {
      return;
    }
    resetProgress();
    setPhase({ kind: "running", action: "reset" });
    try {
      await resetDeviceAsync(port, appendLog);
      setPhase({ kind: "reset" });
    } catch (error) {
      setPhase({
        kind: "failed",
        action: "reset",
        error:
          error instanceof SetupError
            ? error
            : new SetupError("port", (error as Error).message),
      });
    }
  }

  const failedStep = phase.kind === "failed" ? phase.error.step : null;
  const visibleSteps = SETUP_STEPS.filter(
    (candidate) => candidate !== "flash" || !skippedFlash,
  );
  const activeIndex = step ? visibleSteps.indexOf(step) : -1;
  const showSteps =
    (phase.kind === "running" && phase.action === "setup") ||
    phase.kind === "succeeded" ||
    (phase.kind === "failed" && step !== null);

  return (
    <Modal
      overlayProps={{ backgroundOpacity: 0.55, blur: 3 }}
      fullScreen={isMobile}
      scrollAreaComponent={ScrollArea.Autosize}
      centered
      size="lg"
      padding={isMobile ? "md" : "lg"}
      opened={opened}
      onClose={() => {
        if (!running) onClose();
      }}
      withCloseButton={!running}
      closeOnClickOutside={!running}
      closeOnEscape={!running}
      title={
        target ? `Set up ${target.name} over USB` : "Set up an ESP32 over USB"
      }
    >
      <Stack gap="md">
        {!webSerial && (
          <Alert color="red" title="This browser can't use USB devices">
            Setting up an ESP32 needs Web Serial, which Chrome and Edge on a
            computer support. The page must also be served over HTTPS or from
            localhost.
          </Alert>
        )}

        {phase.kind === "form" && (
          <Fragment>
            <Text size="sm" c="dimmed">
              Plug the ESP32 into this computer with a USB cable. Sproot sends
              it a key, and any new Wi-Fi details, over the cable, so they never
              cross the network.
            </Text>
            <Paper withBorder radius="md" p="md">
              <Stack gap="sm">
                <Radio.Group
                  label="Wi-Fi"
                  value={entersWifi ? "new" : "keep"}
                  onChange={(value) => setWifiMode(value as "keep" | "new")}
                >
                  <Stack gap="xs" mt="xs">
                    <Radio
                      value="keep"
                      label="Keep the device's saved Wi-Fi details"
                      description="Sproot asks for them only if the device has none saved."
                      disabled={flash && eraseAll}
                    />
                    <Radio value="new" label="Enter new Wi-Fi details" />
                  </Stack>
                </Radio.Group>
                {entersWifi && (
                  <WifiFields
                    ssid={ssid}
                    password={password}
                    onSsidChange={setSsid}
                    onPasswordChange={setPassword}
                  />
                )}
                {!target && (
                  <TextInput
                    label="Name"
                    description="Optional. Defaults to the device's host name. Ignored when the device is already in Sproot."
                    maxLength={64}
                    value={name}
                    onChange={(event) => setName(event.currentTarget.value)}
                  />
                )}
              </Stack>
            </Paper>
            <Paper withBorder radius="md" p="md">
              <Stack gap="sm">
                <Checkbox
                  label="Flash the firmware first"
                  description="Needed for a new board, or one running older firmware. Keeps the device's saved settings."
                  checked={flash}
                  onChange={(event) => setFlash(event.currentTarget.checked)}
                />
                <Checkbox
                  label="Factory reset (erase everything)"
                  description="Erases the whole flash, including the saved Wi-Fi details, before writing the firmware."
                  disabled={!flash}
                  checked={flash && eraseAll}
                  onChange={(event) => setEraseAll(event.currentTarget.checked)}
                />
              </Stack>
            </Paper>
            {formError && <Alert color="red">{formError}</Alert>}
            <Group justify="space-between" wrap="wrap">
              {confirmReset ? (
                <Group gap="xs">
                  <Text size="sm">
                    Clear the device's Wi-Fi details and key?
                  </Text>
                  <Button
                    size="xs"
                    color="red"
                    variant="light"
                    onClick={startResetAsync}
                  >
                    Reset
                  </Button>
                  <Button
                    size="xs"
                    variant="subtle"
                    onClick={() => setConfirmReset(false)}
                  >
                    Keep
                  </Button>
                </Group>
              ) : (
                <Button
                  variant="subtle"
                  color="red"
                  disabled={!webSerial}
                  onClick={() => setConfirmReset(true)}
                >
                  Reset device…
                </Button>
              )}
              <Button
                disabled={!webSerial}
                onClick={startSetupAsync}
                fullWidth={isMobile}
              >
                Choose port and set up
              </Button>
            </Group>
          </Fragment>
        )}

        {showSteps && (
          <Paper withBorder radius="md" p="md">
            <Stack gap="xs">
              {visibleSteps.map((candidate, index) => {
                const state =
                  failedStep === candidate
                    ? "failed"
                    : phase.kind === "succeeded" || index < activeIndex
                      ? "done"
                      : index === activeIndex
                        ? phase.kind === "failed"
                          ? "failed"
                          : "active"
                        : "pending";
                return (
                  <Group key={candidate} gap="sm" wrap="nowrap">
                    <StepIcon state={state} />
                    <Text
                      size="sm"
                      fw={state === "active" ? 600 : 400}
                      {...(state === "pending" ? { c: "dimmed" } : {})}
                    >
                      {SETUP_STEP_LABELS[candidate]}
                    </Text>
                    {candidate === "identify" && identity && (
                      <Text size="xs" c="dimmed">
                        {identity.hostName}, firmware {identity.version}
                        {identity.ssid ? `, Wi-Fi ${identity.ssid}` : ""}
                      </Text>
                    )}
                    {candidate === "connect" &&
                      state === "active" &&
                      connectionStatus && (
                        <Badge
                          variant="light"
                          color={
                            CONNECTION_STATE_PRESENTATION[
                              connectionStatus.state
                            ].color
                          }
                        >
                          {
                            CONNECTION_STATE_PRESENTATION[
                              connectionStatus.state
                            ].label
                          }
                        </Badge>
                      )}
                  </Group>
                );
              })}
              {step === "flash" && phase.kind === "running" && (
                <Progress value={flashProgress} animated mt="xs" />
              )}
              {notice && (
                <Text size="sm" c="dimmed">
                  {notice}
                </Text>
              )}
            </Stack>
          </Paper>
        )}

        {wifiPrompt && phase.kind === "running" && (
          <Paper withBorder radius="md" p="md">
            <Stack gap="sm">
              <Text fw={600}>Wi-Fi details needed</Text>
              <Text size="sm" c="dimmed">
                {wifiPrompt.ssid === undefined
                  ? "This device's firmware doesn't report its saved Wi-Fi details, so enter the network it should join."
                  : "This device has no saved Wi-Fi details. Enter the network it should join."}
              </Text>
              <WifiFields
                ssid={ssid}
                password={password}
                onSsidChange={setSsid}
                onPasswordChange={setPassword}
              />
              {wifiPromptError && <Alert color="red">{wifiPromptError}</Alert>}
              <Group justify="flex-end">
                <Button onClick={submitWifiPrompt}>Continue</Button>
              </Group>
            </Stack>
          </Paper>
        )}

        {phase.kind === "running" && phase.action === "reset" && (
          <Group gap="sm">
            <Loader size="sm" />
            <Text size="sm">Resetting the device…</Text>
          </Group>
        )}

        {phase.kind === "failed" && (
          <Alert
            color="red"
            title={phase.action === "reset" ? "Reset failed" : "Setup stopped"}
          >
            <Stack gap="xs">
              <Text size="sm">{phase.error.message}</Text>
              {phase.error.hint && <Text size="sm">{phase.error.hint}</Text>}
            </Stack>
          </Alert>
        )}

        {phase.kind === "succeeded" && (
          <Alert color="green" title="The device is connected">
            <Stack gap="xs">
              <Text size="sm">
                {phase.result.hostName} is adopted and connected. You can unplug
                it from this computer and power it where it will live.
              </Text>
              <Text size="sm">
                If it can't join Wi-Fi, it opens a setup hotspot protected by
                this password. You can also find it later in the device's
                settings.
              </Text>
              <Group gap="xs">
                <Code>{phase.result.apPassword}</Code>
                <CopyButton value={phase.result.apPassword}>
                  {({ copied, copy }) => (
                    <Button
                      size="compact-xs"
                      variant="subtle"
                      leftSection={
                        copied ? (
                          <IconCheck size={14} />
                        ) : (
                          <IconCopy size={14} />
                        )
                      }
                      onClick={copy}
                    >
                      {copied ? "Copied" : "Copy"}
                    </Button>
                  )}
                </CopyButton>
              </Group>
            </Stack>
          </Alert>
        )}

        {phase.kind === "reset" && (
          <Alert color="green" title="The device was reset">
            Its Wi-Fi details, key and hotspot password are cleared, and it has
            restarted into an open setup hotspot. To remove it from Sproot as
            well, delete it from the subcontroller list.
          </Alert>
        )}

        {log.length > 0 && (
          <Paper
            withBorder
            radius="sm"
            p="xs"
            style={{ background: "var(--mantine-color-dark-8)" }}
          >
            <ScrollArea h={180} viewportRef={logViewport}>
              {log.map((line, index) => (
                <Text
                  key={index}
                  size="xs"
                  ff="monospace"
                  c="gray.4"
                  style={{ whiteSpace: "pre-wrap" }}
                >
                  [{line.time}] {line.text}
                </Text>
              ))}
            </ScrollArea>
          </Paper>
        )}

        {running && phase.action === "setup" && step !== "flash" && (
          <Group justify="flex-end">
            <Button
              variant="subtle"
              onClick={() => abortRef.current?.abort()}
              disabled={step === "adopt" || step === "provision"}
            >
              Cancel
            </Button>
          </Group>
        )}

        {(phase.kind === "failed" || phase.kind === "reset") && (
          <Group justify="flex-end">
            <Button variant="subtle" onClick={onClose}>
              Close
            </Button>
            <Button
              onClick={() => {
                const flashed =
                  phase.kind === "failed" &&
                  phase.action === "setup" &&
                  !skippedFlash &&
                  phase.error.step !== "flash" &&
                  phase.error.step !== "port";
                if (flashed) {
                  setFlash(false);
                }
                setPhase({ kind: "form" });
              }}
            >
              Back to setup
            </Button>
          </Group>
        )}

        {phase.kind === "succeeded" && (
          <Group justify="flex-end">
            <Button onClick={onClose}>Done</Button>
          </Group>
        )}
      </Stack>
    </Modal>
  );
}

function StepIcon({
  state,
}: {
  state: "pending" | "active" | "done" | "failed";
}) {
  switch (state) {
    case "done":
      return (
        <ThemeIcon size="sm" radius="xl" color="green" variant="light">
          <IconCheck size={14} />
        </ThemeIcon>
      );
    case "failed":
      return (
        <ThemeIcon size="sm" radius="xl" color="red" variant="light">
          <IconX size={14} />
        </ThemeIcon>
      );
    case "active":
      return <Loader size={18} />;
    default:
      return (
        <ThemeIcon size="sm" radius="xl" color="gray" variant="subtle">
          <IconCircle size={14} />
        </ThemeIcon>
      );
  }
}

function WifiFields({
  ssid,
  password,
  onSsidChange,
  onPasswordChange,
}: {
  ssid: string;
  password: string;
  onSsidChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
}) {
  return (
    <Fragment>
      <TextInput
        label="Wi-Fi network"
        description="The network Sproot is on. ESP32s only join 2.4 GHz networks."
        required
        autoComplete="off"
        value={ssid}
        onChange={(event) => onSsidChange(event.currentTarget.value)}
      />
      <PasswordInput
        label="Wi-Fi password"
        description="Leave empty for an open network."
        autoComplete="off"
        value={password}
        onChange={(event) => onPasswordChange(event.currentTarget.value)}
      />
    </Fragment>
  );
}
