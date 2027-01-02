import { assert } from "chai";
import type { Answer, Packet } from "dns-packet";

import { MdnsDeviceTable } from "../MdnsDeviceTable";

const SERVICE = "_sproot-device._tcp.local";

function announcement(
  options: {
    instance?: string;
    host?: string;
    port?: number;
    ipv4?: string[];
    ipv6?: string[];
    ptrTtl?: number;
    srvTtl?: number;
    addressTtl?: number;
    service?: string;
  } = {},
): Packet {
  const instance = options.instance ?? "greenhouse-1";
  const service = options.service ?? SERVICE;
  const host = options.host ?? "greenhouse-1.local";
  const fqdn = `${instance}.${service}`;
  const additionals: Answer[] = [
    {
      type: "SRV",
      name: fqdn,
      ttl: options.srvTtl ?? 120,
      data: { target: host, port: options.port ?? 80 },
    },
    { type: "TXT", name: fqdn, ttl: 4500, data: ["board=esp32"] },
    ...(options.ipv4 ?? ["192.168.1.10"]).map((address): Answer => ({
      type: "A",
      name: host,
      ttl: options.addressTtl ?? 120,
      data: address,
    })),
    ...(options.ipv6 ?? []).map((address): Answer => ({
      type: "AAAA",
      name: host,
      ttl: options.addressTtl ?? 120,
      data: address,
    })),
  ];
  return {
    type: "response",
    answers: [{ type: "PTR", name: service, ttl: options.ptrTtl ?? 4500, data: fqdn }],
    additionals,
  };
}

describe("MdnsDeviceTable.ts tests", () => {
  let table: MdnsDeviceTable;

  beforeEach(() => {
    table = new MdnsDeviceTable("sproot-device");
  });

  it("builds the service fqdn from the type", () => {
    assert.equal(table.serviceFqdn, SERVICE);
  });

  it("adds a newly announced device", () => {
    const result = table.apply(announcement({ port: 8080 }), 0);

    assert.lengthOf(result.added, 1);
    assert.isEmpty(result.changed);
    assert.isEmpty(result.removed);
    assert.deepEqual(table.devices, [
      { name: "greenhouse-1", hostName: "greenhouse-1.local", address: ["192.168.1.10"] },
    ]);
    const [entry] = table.entries;
    assert.equal(entry!.fqdn, `greenhouse-1.${SERVICE}`);
    assert.equal(entry!.port, 8080);
    assert.equal(entry!.expiresAt, 120000);
    assert.equal(table.getIPAddressByHostName("greenhouse-1.local"), "192.168.1.10");
  });

  it("reads records from answers as well as additionals", () => {
    const packet = announcement();
    table.apply({ type: "response", answers: [...packet.answers!, ...packet.additionals!] }, 0);

    assert.equal(table.getIPAddressByHostName("greenhouse-1.local"), "192.168.1.10");
  });

  it("ignores a PTR record without a matching SRV record", () => {
    const result = table.apply(
      {
        type: "response",
        answers: [{ type: "PTR", name: SERVICE, ttl: 4500, data: `greenhouse-1.${SERVICE}` }],
      },
      0,
    );

    assert.isEmpty(result.added);
    assert.isEmpty(table.entries);
  });

  it("replaces the address when a later response carries a new one", () => {
    table.apply(announcement({ ipv4: ["192.168.1.10"] }), 0);
    const result = table.apply(announcement({ ipv4: ["192.168.1.42"] }), 30000);

    assert.isEmpty(result.added);
    assert.lengthOf(result.changed, 1);
    assert.equal(table.getIPAddressByHostName("greenhouse-1.local"), "192.168.1.42");
    assert.deepEqual(table.devices, [
      { name: "greenhouse-1", hostName: "greenhouse-1.local", address: ["192.168.1.42"] },
    ]);
  });

  it("updates the address from a bare A record announcement for a known host", () => {
    table.apply(announcement(), 0);
    const result = table.apply(
      {
        type: "response",
        answers: [{ type: "A", name: "greenhouse-1.local", ttl: 120, data: "10.0.0.5" }],
      },
      60000,
    );

    assert.lengthOf(result.changed, 1);
    assert.equal(table.getIPAddressByHostName("greenhouse-1.local"), "10.0.0.5");
    assert.equal(table.entries[0]!.expiresAt, 180000);
  });

  it("follows a changed SRV target and port", () => {
    table.apply(announcement(), 0);
    table.apply(announcement({ host: "renamed.local", port: 81, ipv4: ["192.168.1.11"] }), 1000);

    assert.isNull(table.getIPAddressByHostName("greenhouse-1.local"));
    assert.equal(table.getIPAddressByHostName("renamed.local"), "192.168.1.11");
    assert.equal(table.entries[0]!.port, 81);
  });

  it("does not report a change when a response repeats the same records", () => {
    table.apply(announcement(), 0);
    const result = table.apply(announcement(), 60000);

    assert.isEmpty(result.added);
    assert.isEmpty(result.changed);
    assert.isEmpty(result.removed);
  });

  it("expires an entry after its TTL", () => {
    table.apply(announcement({ srvTtl: 120, addressTtl: 120 }), 0);

    assert.isEmpty(table.expire(120000));
    const removed = table.expire(120001);

    assert.lengthOf(removed, 1);
    assert.equal(removed[0]!.name, "greenhouse-1");
    assert.isEmpty(table.devices);
    assert.isNull(table.getIPAddressByHostName("greenhouse-1.local"));
  });

  it("uses the shortest SRV or address TTL and ignores the PTR TTL for expiry", () => {
    table.apply(announcement({ ptrTtl: 4500, srvTtl: 120, addressTtl: 90 }), 0);

    assert.equal(table.entries[0]!.expiresAt, 90000);
  });

  it("keeps an entry that keeps being refreshed", () => {
    for (let now = 0; now <= 600000; now += 60000) {
      table.apply(announcement(), now);
      assert.isEmpty(table.expire(now + 60000));
    }

    assert.lengthOf(table.devices, 1);
  });

  it("refreshes the expiry from a PTR-only response using the last TTL", () => {
    table.apply(announcement(), 0);
    table.apply(
      {
        type: "response",
        answers: [{ type: "PTR", name: SERVICE, ttl: 4500, data: `greenhouse-1.${SERVICE}` }],
      },
      100000,
    );

    assert.equal(table.entries[0]!.expiresAt, 220000);
    assert.equal(table.getIPAddressByHostName("greenhouse-1.local"), "192.168.1.10");
  });

  it("removes an entry on a goodbye packet", () => {
    table.apply(announcement(), 0);
    const result = table.apply(
      {
        type: "response",
        answers: [{ type: "PTR", name: SERVICE, ttl: 0, data: `greenhouse-1.${SERVICE}` }],
      },
      1000,
    );

    assert.lengthOf(result.removed, 1);
    assert.isEmpty(table.entries);
    assert.isNull(table.getIPAddressByHostName("greenhouse-1.local"));
  });

  it("ignores a goodbye for an unknown instance", () => {
    const result = table.apply(announcement({ ptrTtl: 0 }), 0);

    assert.isEmpty(result.added);
    assert.isEmpty(result.removed);
    assert.isEmpty(table.entries);
  });

  it("removes an entry whose SRV record has a TTL of 0", () => {
    table.apply(announcement(), 0);
    const result = table.apply(announcement({ srvTtl: 0 }), 1000);

    assert.lengthOf(result.removed, 1);
    assert.isEmpty(table.entries);
  });

  it("drops an address announced with a TTL of 0", () => {
    table.apply(announcement({ ipv4: ["192.168.1.10"] }), 0);
    table.apply(
      {
        type: "response",
        answers: [{ type: "A", name: "greenhouse-1.local", ttl: 0, data: "192.168.1.10" }],
      },
      1000,
    );

    assert.isEmpty(table.devices);
    assert.isNull(table.getIPAddressByHostName("greenhouse-1.local"));
  });

  it("ignores other service types", () => {
    const result = table.apply(
      announcement({ service: "_http._tcp.local", instance: "printer", host: "printer.local" }),
      0,
    );

    assert.isEmpty(result.added);
    assert.isEmpty(table.entries);
    assert.isNull(table.getIPAddressByHostName("printer.local"));
  });

  it("matches names without regard to case", () => {
    table.apply(
      announcement({ service: "_Sproot-Device._TCP.local", instance: "Greenhouse-1" }),
      0,
    );

    assert.lengthOf(table.devices, 1);
    assert.equal(table.devices[0]!.name, "Greenhouse-1");
  });

  it("lists multiple addresses with IPv4 first", () => {
    table.apply(announcement({ ipv4: ["192.168.1.10", "10.0.0.10"], ipv6: ["fe80::1"] }), 0);

    assert.deepEqual(table.devices, [
      {
        name: "greenhouse-1",
        hostName: "greenhouse-1.local",
        address: ["192.168.1.10", "10.0.0.10", "fe80::1"],
      },
    ]);
    assert.equal(table.getIPAddressByHostName("greenhouse-1.local"), "192.168.1.10");
  });

  it("keeps IPv6 addresses when a later response carries only A records", () => {
    table.apply(announcement({ ipv4: ["192.168.1.10"], ipv6: ["fe80::1"] }), 0);
    table.apply(announcement({ ipv4: ["192.168.1.20"] }), 1000);

    assert.deepEqual(table.devices[0]!.address, ["192.168.1.20", "fe80::1"]);
  });

  it("tracks several devices independently", () => {
    table.apply(announcement({ instance: "a", host: "a.local", ipv4: ["192.168.1.1"] }), 0);
    table.apply(announcement({ instance: "b", host: "b.local", ipv4: ["192.168.1.2"] }), 0);
    table.apply(announcement({ instance: "b", host: "b.local", ipv4: ["192.168.1.3"] }), 1000);

    assert.equal(table.getIPAddressByHostName("a.local"), "192.168.1.1");
    assert.equal(table.getIPAddressByHostName("b.local"), "192.168.1.3");
  });

  it("omits devices with no known address", () => {
    table.apply(announcement({ ipv4: [] }), 0);

    assert.lengthOf(table.entries, 1);
    assert.isEmpty(table.devices);
    assert.isNull(table.getIPAddressByHostName("greenhouse-1.local"));
  });

  it("returns null for unknown and null hosts", () => {
    table.apply(announcement(), 0);

    assert.isNull(table.getIPAddressByHostName("missing.local"));
    assert.isNull(table.getIPAddressByHostName(null));
  });

  it("ignores packets with no records", () => {
    const result = table.apply({ type: "response" }, 0);

    assert.deepEqual(result, { added: [], changed: [], removed: [] });
  });
});
