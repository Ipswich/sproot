type SDBSubcontroller = {
  id: number;
  name: string;
  type: string;
  hostName: string;
  /** The device key as 64 hex characters, or null before the device is adopted. */
  deviceKey: string | null;
  /** A key sent to the device during adoption, which replaces `deviceKey` after a handshake succeeds with it. */
  pendingDeviceKey: string | null;
  /** The password of the device's setup hotspot. */
  hotspotPassword: string | null;
  /**
   * A hotspot password sent to the device during adoption, which replaces `hotspotPassword` once
   * the device accepts it.
   */
  pendingHotspotPassword: string | null;
};

export type { SDBSubcontroller };
