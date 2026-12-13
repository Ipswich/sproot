import makeMdns from "multicast-dns";
import winston from "winston";

import { MDNS_SERVICE_TYPE } from "@sproot/common/utility/Constants";
import { MdnsDevice, MdnsDeviceEntry, MdnsDeviceTable } from "./MdnsDeviceTable";

export const MDNS_REFRESH_INTERVAL_MS = 60000;

export class MdnsService implements Disposable {
  readonly #mdns: makeMdns.MulticastDNS;
  readonly #table = new MdnsDeviceTable(MDNS_SERVICE_TYPE);
  readonly #logger: winston.Logger;
  readonly #refreshTimer: NodeJS.Timeout;

  constructor(logger: winston.Logger, createMdns: () => makeMdns.MulticastDNS = makeMdns) {
    this.#logger = logger;
    this.#mdns = createMdns();

    this.#mdns.on("response", (packet) => {
      const { added, changed, removed } = this.#table.apply(packet, Date.now());
      for (const entry of added) {
        this.#logger.info(`Discovered MDNS service: ${describe(entry)}`);
      }
      for (const entry of changed) {
        this.#logger.info(`MDNS service updated: ${describe(entry)}`);
      }
      for (const entry of removed) {
        this.#logger.info(`MDNS service expired: ${entry.name} at ${entry.host}:${entry.port}`);
      }
    });
    this.#mdns.on("error", (error) => {
      this.#logger.error(`MDNS error: ${error.message}`);
    });

    this.#query();
    this.#refreshTimer = setInterval(() => {
      for (const entry of this.#table.expire(Date.now())) {
        this.#logger.info(`MDNS service expired: ${entry.name} at ${entry.host}:${entry.port}`);
      }
      this.#query();
    }, MDNS_REFRESH_INTERVAL_MS);
  }

  get devices(): MdnsDevice[] {
    return this.#table.devices;
  }

  getIPAddressByHostName(hostName: string | null): string | null {
    return this.#table.getIPAddressByHostName(hostName);
  }

  [Symbol.dispose](): void {
    clearInterval(this.#refreshTimer);
    this.#mdns.removeAllListeners("response");
    this.#mdns.destroy();
  }

  #query(): void {
    this.#mdns.query({ questions: [{ name: this.#table.serviceFqdn, type: "PTR" }] }, (error) => {
      if (error) {
        this.#logger.error(`MDNS query failed: ${error.message}`);
      }
    });
  }
}

function describe(entry: MdnsDeviceEntry): string {
  const addresses = [...entry.ipv4, ...entry.ipv6].join(", ");
  return `${entry.name} at ${entry.host}:${entry.port} (${addresses})`;
}
