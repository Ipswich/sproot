import type { ESP32ConnectionState } from "@sproot/common/api/v2/Schemas";
import {
  Icon,
  IconAntennaBars5,
  IconAntennaBarsOff,
  IconCpu,
  IconLoader,
  IconLockX,
  IconUsb,
} from "@tabler/icons-react";

interface ConnectionStatePresentation {
  label: string;
  color: string;
  description: string;
  /** What the user can do about it, if anything. */
  action?: "setUp" | "reflash";
  Icon: Icon;
}

export const CONNECTION_STATE_PRESENTATION: Record<
  ESP32ConnectionState,
  ConnectionStatePresentation
> = {
  connected: {
    label: "Connected",
    color: "green",
    description: "Sproot has an encrypted connection to the device.",
    Icon: IconAntennaBars5,
  },
  connecting: {
    label: "Connecting",
    color: "yellow",
    description: "Sproot is opening the encrypted connection to the device.",
    Icon: IconLoader,
  },
  unreachable: {
    label: "Unreachable",
    color: "red",
    description:
      "Sproot can't reach the device. Check that it has power and is on the same network as Sproot. A device that can't join Wi-Fi opens its setup hotspot instead.",
    Icon: IconAntennaBarsOff,
  },
  handshakeFailed: {
    label: "Handshake failed",
    color: "red",
    description:
      "The device refused Sproot's key. It may have been reset, or set up by another Sproot. Set it up again over USB.",
    action: "setUp",
    Icon: IconLockX,
  },
  oldFirmware: {
    label: "Old firmware",
    color: "orange",
    description:
      "The device runs firmware from before encrypted connections. Reflash it over USB, which also sets it up again.",
    action: "reflash",
    Icon: IconCpu,
  },
  notAdopted: {
    label: "Not adopted",
    color: "gray",
    description:
      "Sproot has no key for this device yet, as for a device added before encrypted connections. Set it up over USB to adopt it.",
    action: "setUp",
    Icon: IconUsb,
  },
};
