import type { Answer, Packet, StringAnswer } from "dns-packet";

export interface MdnsDeviceEntry {
  name: string;
  fqdn: string;
  host: string;
  port: number;
  ipv4: string[];
  ipv6: string[];
  ttlMs: number;
  expiresAt: number;
}

export interface MdnsDevice {
  name: string;
  hostName: string;
  address: string | string[];
}

export interface MdnsApplyResult {
  added: MdnsDeviceEntry[];
  changed: MdnsDeviceEntry[];
  removed: MdnsDeviceEntry[];
}

/**
 * Tracks the instances of one DNS-SD service type from decoded mDNS response packets. Each
 * response that mentions an instance, its SRV target or that host's addresses refreshes it.
 */
export class MdnsDeviceTable {
  readonly #serviceFqdn: string;
  readonly #entries = new Map<string, MdnsDeviceEntry>();

  constructor(serviceType: string, protocol: "tcp" | "udp" = "tcp") {
    this.#serviceFqdn = `_${serviceType}._${protocol}.local`;
  }

  get serviceFqdn(): string {
    return this.#serviceFqdn;
  }

  get entries(): MdnsDeviceEntry[] {
    return [...this.#entries.values()];
  }

  get devices(): MdnsDevice[] {
    const devices: MdnsDevice[] = [];
    for (const entry of this.#entries.values()) {
      const addresses = addressesOf(entry);
      if (addresses.length === 0) {
        continue;
      }
      devices.push({
        name: entry.name,
        hostName: entry.host,
        address: addresses.length === 1 ? addresses[0]! : addresses,
      });
    }
    return devices;
  }

  getIPAddressByHostName(hostName: string | null): string | null {
    if (hostName == null) {
      return null;
    }
    for (const entry of this.#entries.values()) {
      if (entry.host === hostName) {
        const addresses = addressesOf(entry);
        if (addresses.length > 0) {
          return addresses[0]!;
        }
      }
    }
    return null;
  }

  apply(packet: Packet, now: number): MdnsApplyResult {
    const result: MdnsApplyResult = { added: [], changed: [], removed: [] };
    const records = [...(packet.answers ?? []), ...(packet.additionals ?? [])];

    for (const record of records) {
      if (record.type !== "PTR" || !sameName(record.name, this.#serviceFqdn)) {
        continue;
      }
      const fqdn = record.data;
      const key = fqdn.toLowerCase();
      const existing = this.#entries.get(key);
      if (record.ttl === 0) {
        if (existing) {
          this.#entries.delete(key);
          result.removed.push(existing);
        }
        continue;
      }
      if (existing) {
        continue;
      }
      const srv = findSrv(records, fqdn);
      if (!srv || srv.ttl === 0) {
        continue;
      }
      const entry: MdnsDeviceEntry = {
        name: instanceName(fqdn, this.#serviceFqdn),
        fqdn,
        host: srv.data.target,
        port: srv.data.port,
        ipv4: [],
        ipv6: [],
        ttlMs: 0,
        expiresAt: now,
      };
      this.#entries.set(key, entry);
      result.added.push(entry);
    }

    for (const [key, entry] of this.#entries) {
      const before = `${entry.host}:${entry.port} ${addressesOf(entry).join(",")}`;
      const ttls: number[] = [];

      const srv = findSrv(records, entry.fqdn);
      if (srv) {
        if (srv.ttl === 0) {
          this.#entries.delete(key);
          result.removed.push(entry);
          continue;
        }
        entry.host = srv.data.target;
        entry.port = srv.data.port;
        ttls.push(srv.ttl ?? 0);
      }

      for (const type of ["A", "AAAA"] as const) {
        const addressRecords = records.filter(
          (record): record is AddressRecord =>
            record.type === type && sameName(record.name, entry.host),
        );
        if (addressRecords.length === 0) {
          continue;
        }
        const live = addressRecords.filter((record) => record.ttl !== 0);
        const addresses = [...new Set(live.map((record) => record.data))];
        if (type === "A") {
          entry.ipv4 = addresses;
        } else {
          entry.ipv6 = addresses;
        }
        ttls.push(...live.map((record) => record.ttl ?? 0));
      }

      const refreshTtls = ttls.filter((ttl) => ttl > 0);
      if (refreshTtls.length > 0) {
        entry.ttlMs = Math.min(...refreshTtls) * 1000;
      }
      if (refreshTtls.length > 0 || mentionsInstance(records, entry)) {
        entry.expiresAt = now + entry.ttlMs;
      }

      const after = `${entry.host}:${entry.port} ${addressesOf(entry).join(",")}`;
      if (before !== after && !result.added.includes(entry)) {
        result.changed.push(entry);
      }
    }

    return result;
  }

  /** Removes and returns the entries whose expiry is before `now`. */
  expire(now: number): MdnsDeviceEntry[] {
    const removed: MdnsDeviceEntry[] = [];
    for (const [key, entry] of this.#entries) {
      if (entry.expiresAt < now) {
        this.#entries.delete(key);
        removed.push(entry);
      }
    }
    return removed;
  }
}

type SrvRecord = Extract<Answer, { type: "SRV" }>;
type AddressRecord = StringAnswer & { type: "A" | "AAAA" };

function findSrv(records: Answer[], fqdn: string): SrvRecord | undefined {
  return records.find(
    (record): record is SrvRecord => record.type === "SRV" && sameName(record.name, fqdn),
  );
}

function mentionsInstance(records: Answer[], entry: MdnsDeviceEntry): boolean {
  return records.some(
    (record) => record.type === "PTR" && record.ttl !== 0 && sameName(record.data, entry.fqdn),
  );
}

function addressesOf(entry: MdnsDeviceEntry): string[] {
  return [...entry.ipv4, ...entry.ipv6];
}

function sameName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

function instanceName(fqdn: string, serviceFqdn: string): string {
  const suffix = `.${serviceFqdn}`;
  return sameName(fqdn.slice(-suffix.length), suffix) ? fqdn.slice(0, -suffix.length) : fqdn;
}
