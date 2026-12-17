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
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getFirmwareManifestAsync } from "@sproot/sproot-client/src/requests/requests_v2";
import { IconCheck, IconCircle, IconCopy, IconX } from "@tabler/icons-react";
import { ConnectionStatus } from "@sproot/common/esp32/ConnectionStatus";
import { PROTOCOL_VERSION } from "@sproot/common/esp32/Protocol";
import { getWebSerial, WebSerialPort } from "./esp32/SerialLink";
import {
  DeviceIdentity,
  readDeviceAsync,
  resetDeviceAsync,
  sameHostName,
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
import ConfirmDeleteButton from "../../../components/ConfirmDeleteButton";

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
  /** Ticks "Flash firmware" when the modal opens. */
  flashByDefault: boolean;
  onAdopted: () => void;
}

type Phase =
  | { kind: "form" }
  | { kind: "running"; action: "setup" | "reset" }
  | { kind: "succeeded"; result: SetupResult }
  | { kind: "reset" }
  | { kind: "failed"; action: "setup" | "reset"; error: SetupError };

type DeviceRead =
  | { kind: "idle" }
  | { kind: "reading"; notice: string | null }
  | { kind: "read"; identity: DeviceIdentity }
  | { kind: "failed"; error: SetupError };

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
  const firmwareManifestQuery = useQuery({
    queryKey: ["firmware-manifest"],
    queryFn: getFirmwareManifestAsync,
    enabled: opened,
  });
  const webSerial = getWebSerial();

  const [wifiMode, setWifiMode] = useState<"keep" | "new">("keep");
  const [ssid, setSsid] = useState("");
  const [password, setPassword] = useState("");
  const [wifiPrompt, setWifiPrompt] = useState<DeviceIdentity | null>(null);
  const [wifiPromptError, setWifiPromptError] = useState<string | null>(null);
  const wifiAnswerRef = useRef<((details: WifiDetails) => void) | null>(null);
  const [name, setName] = useState("");
  const [flashChosen, setFlash] = useState(flashByDefault);
  const [eraseAll, setEraseAll] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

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
  const [deviceRead, setDeviceRead] = useState<DeviceRead>({ kind: "idle" });
  const portRef = useRef<WebSerialPort | null>(null);
  const readAbortRef = useRef<AbortController | null>(null);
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
      setDeviceRead({ kind: "idle" });
      portRef.current = null;
    } else {
      readAbortRef.current?.abort();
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

  /** Asks the browser for a port, or reuses the one Select device chose; null when the user closes the port picker. */
  async function choosePortAsync(): Promise<WebSerialPort | null> {
    if (portRef.current) {
      return portRef.current;
    }
    if (!webSerial) {
      return null;
    }
    try {
      portRef.current = await webSerial.requestPort();
      return portRef.current;
    } catch (error) {
      if ((error as Error).name === "NotFoundError") {
        return null;
      }
      throw error;
    }
  }

  const readIdentity = deviceRead.kind === "read" ? deviceRead.identity : null;
  /** An empty SSID means none is saved; firmware that does not report it leaves the SSID undefined. */
  const hasNoSavedWifi = readIdentity?.ssid === "";
  const entersWifi = wifiMode === "new" || eraseAll || hasNoSavedWifi;
  const reading = deviceRead.kind === "reading";
  /**
   * A board that opened but never answered can still be flashed; only one that answered can be reset. A board with no
   * saved Wi-Fi network has nothing to reset, since the device saves its key only alongside a network.
   */
  const canFlash =
    readIdentity !== null ||
    (deviceRead.kind === "failed" && deviceRead.error.step !== "port");
  /** Setup needs this Sproot's firmware, so a board that never answered or speaks another protocol must be flashed. */
  const needsFlash =
    (deviceRead.kind === "failed" && deviceRead.error.step !== "port") ||
    (readIdentity !== null && readIdentity.protocol !== PROTOCOL_VERSION);
  const firmwareVersion = firmwareManifestQuery.data?.version;
  const firmwareUpToDate =
    readIdentity !== null &&
    !needsFlash &&
    firmwareVersion !== undefined &&
    readIdentity.version === firmwareVersion;
  const flash = (flashChosen && !firmwareUpToDate) || eraseAll || needsFlash;
  const wrongBoard =
    readIdentity !== null &&
    target !== undefined &&
    !sameHostName(readIdentity.hostName, target.hostName);

  async function readDeviceFromFormAsync() {
    portRef.current = null;
    const port = await choosePortAsync();
    if (!port) {
      return;
    }
    const abort = new AbortController();
    readAbortRef.current = abort;
    setDeviceRead({ kind: "reading", notice: null });
    try {
      const identity = await readDeviceAsync(port, {
        signal: abort.signal,
        onLog: () => {},
        onNotice: (notice) =>
          setDeviceRead((current) =>
            current.kind === "reading" ? { kind: "reading", notice } : current,
          ),
      });
      setDeviceRead({ kind: "read", identity });
    } catch (error) {
      if (error instanceof SetupCancelled) {
        setDeviceRead({ kind: "idle" });
        return;
      }
      const failure =
        error instanceof SetupError
          ? error
          : new SetupError("port", (error as Error).message);
      if (failure.step === "port") {
        portRef.current = null;
      }
      setDeviceRead({
        kind: "failed",
        error:
          error instanceof SetupError
            ? error
            : new SetupError("port", (error as Error).message),
      });
    } finally {
      readAbortRef.current = null;
    }
  }

  /** Pauses setup until the user enters Wi-Fi credentials for a device that has none saved. */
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
    setDeviceRead({ kind: "idle" });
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
      portRef.current = null;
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
    const port = await choosePortAsync();
    if (!port) {
      return;
    }
    resetProgress();
    setDeviceRead({ kind: "idle" });
    setPhase({ kind: "running", action: "reset" });
    try {
      await resetDeviceAsync(port, appendLog);
      setPhase({ kind: "reset" });
    } catch (error) {
      portRef.current = null;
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
              To initialize the Sproot firmware, connect your ESP32 to this
              computer with a USB cable, click "Select device", then click
              "Flash".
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
                    disabled={!webSerial || reading}
                    loading={reading}
                    onClick={readDeviceFromFormAsync}
                  >
                    Select device
                  </Button>
                </Group>
                <Radio.Group
                  label="Wi-Fi"
                  value={entersWifi ? "new" : "keep"}
                  onChange={(value) => setWifiMode(value as "keep" | "new")}
                >
                  <Stack gap="xs" mt="xs">
                    <Radio
                      value="keep"
                      label={
                        readIdentity?.ssid
                          ? `Keep the device's saved Wi-Fi credentials (${readIdentity.ssid})`
                          : "Keep the device's saved Wi-Fi credentials"
                      }
                      disabled={!canFlash || eraseAll || hasNoSavedWifi}
                    />
                    <Radio
                      value="new"
                      label="Enter new Wi-Fi credentials"
                      disabled={!canFlash}
                    />
                  </Stack>
                </Radio.Group>
                {entersWifi && (
                  <WifiFields
                    ssid={ssid}
                    password={password}
                    disabled={!canFlash}
                    onSsidChange={setSsid}
                    onPasswordChange={setPassword}
                  />
                )}
                {!target && (
                  <TextInput
                    disabled={!canFlash}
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
                  label="Factory reset (erase everything)"
                  description="Erases the whole flash, including existing firmware and the saved Wi-Fi credentials, then flashes the firmware."
                  disabled={!canFlash}
                  checked={eraseAll}
                  onChange={(event) => setEraseAll(event.currentTarget.checked)}
                />
                <Checkbox
                  label="Flash firmware"
                  description={
                    firmwareUpToDate
                      ? `The device already runs this Sproot's firmware, ${firmwareVersion}.`
                      : "Needed for a new board, or one running older firmware. Keeps the device's saved settings."
                  }
                  disabled={
                    !canFlash || eraseAll || needsFlash || firmwareUpToDate
                  }
                  checked={flash}
                  onChange={(event) => setFlash(event.currentTarget.checked)}
                />
              </Stack>
            </Paper>
            {formError && <Alert color="red">{formError}</Alert>}
            <Group justify="space-between" wrap="wrap">
              <Button
                variant="light"
                disabled={!webSerial || !canFlash || wrongBoard}
                onClick={startSetupAsync}
                fullWidth={isMobile}
              >
                {flash ? "Flash" : "Configure"}
              </Button>
              <ConfirmDeleteButton
                disabled={!webSerial || readIdentity === null || hasNoSavedWifi}
                confirmLabel="Confirm erase"
                buttonProps={{ variant: "light", fullWidth: isMobile }}
                onConfirm={startResetAsync}
              >
                Erase Wi-Fi and key
              </ConfirmDeleteButton>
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
              <Text fw={600}>Wi-Fi credentials needed</Text>
              <Text size="sm" c="dimmed">
                {wifiPrompt.ssid === undefined
                  ? "This device's firmware doesn't report its saved Wi-Fi credentials, so enter the network it should join."
                  : "This device has no saved Wi-Fi credentials. Enter the network it should join."}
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
            <Text size="sm">Erasing the Wi-Fi and key…</Text>
          </Group>
        )}

        {phase.kind === "failed" && (
          <Alert
            color="red"
            title={phase.action === "reset" ? "Erase failed" : "Setup stopped"}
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
            Its Wi-Fi credentials, key and hotspot password are cleared, and it
            has restarted into an open setup hotspot. To remove it from Sproot
            as well, delete it from the subcontroller list.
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
              variant="light"
              color="gray"
              onClick={() => abortRef.current?.abort()}
              disabled={step === "adopt" || step === "provision"}
            >
              Cancel
            </Button>
          </Group>
        )}

        {(phase.kind === "failed" || phase.kind === "reset") && (
          <Group justify="space-between">
            <Button
              variant="light"
              onClick={() => {
                const flashed =
                  phase.kind === "failed" &&
                  phase.action === "setup" &&
                  !skippedFlash &&
                  phase.error.step !== "flash" &&
                  phase.error.step !== "port";
                if (flashed) {
                  setFlash(false);
                  setEraseAll(false);
                }
                setPhase({ kind: "form" });
              }}
            >
              Back to setup
            </Button>
            <Button variant="light" color="gray" onClick={onClose}>
              Close
            </Button>
          </Group>
        )}

        {phase.kind === "succeeded" && (
          <Group justify="flex-end">
            <Button variant="light" onClick={onClose}>
              Done
            </Button>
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
  disabled = false,
}: {
  ssid: string;
  password: string;
  disabled?: boolean;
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
        disabled={disabled}
        value={ssid}
        onChange={(event) => onSsidChange(event.currentTarget.value)}
      />
      <PasswordInput
        label="Wi-Fi password"
        description="Leave empty for an open network."
        autoComplete="off"
        disabled={disabled}
        value={password}
        onChange={(event) => onPasswordChange(event.currentTarget.value)}
      />
    </Fragment>
  );
}

/** Shows what Select device found, so the form can offer only the Wi-Fi choices that apply. */
function DeviceReadSummary({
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
