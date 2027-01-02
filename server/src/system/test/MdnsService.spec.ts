import { assert } from "chai";
import { EventEmitter } from "events";
import type makeMdns from "multicast-dns";
import sinon from "sinon";
import winston from "winston";

import { MDNS_REFRESH_INTERVAL_MS, MdnsService } from "../MdnsService";

const SERVICE = "_sproot-device._tcp.local";

class FakeMdns extends EventEmitter {
  query = sinon.stub();
  destroy = sinon.stub();
}

function announcement(address: string, ptrTtl = 4500) {
  const fqdn = `greenhouse-1.${SERVICE}`;
  return {
    type: "response",
    questions: [],
    authorities: [],
    answers: [{ type: "PTR", name: SERVICE, ttl: ptrTtl, data: fqdn }],
    additionals: [
      { type: "SRV", name: fqdn, ttl: 120, data: { target: "greenhouse-1.local", port: 80 } },
      { type: "A", name: "greenhouse-1.local", ttl: 120, data: address },
    ],
  };
}

function messages(spy: sinon.SinonSpy): string[] {
  return spy.getCalls().map((call) => call.args[0] as string);
}

describe("MdnsService.ts tests", () => {
  let clock: sinon.SinonFakeTimers;
  let fake: FakeMdns;
  let logger: winston.Logger;
  let service: MdnsService;

  beforeEach(() => {
    clock = sinon.useFakeTimers({ now: 0 });
    fake = new FakeMdns();
    logger = winston.createLogger({
      transports: [new winston.transports.Console({ silent: true })],
    });
    service = new MdnsService(logger, () => fake as unknown as makeMdns.MulticastDNS);
  });

  afterEach(() => {
    service[Symbol.dispose]();
    clock.restore();
    sinon.restore();
  });

  it("queries for the service type on start and every interval", () => {
    assert.isTrue(fake.query.calledOnce);
    assert.deepEqual(fake.query.firstCall.args[0], {
      questions: [{ name: SERVICE, type: "PTR" }],
    });

    clock.tick(MDNS_REFRESH_INTERVAL_MS);
    assert.equal(fake.query.callCount, 2);
    clock.tick(MDNS_REFRESH_INTERVAL_MS * 2);
    assert.equal(fake.query.callCount, 4);
  });

  it("logs a failed query", () => {
    const errorSpy = sinon.spy(logger, "error");
    const callback = fake.query.firstCall.args[1] as (error: Error | null) => void;

    callback(new Error("send failed"));
    callback(null);

    assert.deepEqual(messages(errorSpy), ["MDNS query failed"]);
    assert.isTrue(
      (errorSpy as sinon.SinonSpy).calledWith("MDNS query failed", {
        err: sinon.match.has("message", "send failed"),
      }),
    );
  });

  it("logs socket errors", () => {
    const errorSpy = sinon.spy(logger, "error");

    fake.emit("error", new Error("bind failed"));

    assert.deepEqual(messages(errorSpy), ["MDNS error"]);
    assert.isTrue(
      (errorSpy as sinon.SinonSpy).calledWith("MDNS error", {
        err: sinon.match.has("message", "bind failed"),
      }),
    );
  });

  it("applies responses and follows address changes", () => {
    const infoSpy = sinon.spy(logger, "info");
    fake.emit("response", announcement("192.168.1.10"));

    assert.deepEqual(service.devices, [
      { name: "greenhouse-1", hostName: "greenhouse-1.local", address: ["192.168.1.10"] },
    ]);
    assert.equal(service.getIPAddressByHostName("greenhouse-1.local"), "192.168.1.10");
    assert.isNull(service.getIPAddressByHostName(null));
    assert.isNull(service.getIPAddressByHostName("missing.local"));
    assert.match(messages(infoSpy)[0]!, /^Discovered MDNS service/);

    fake.emit("response", announcement("192.168.1.42"));

    assert.equal(service.getIPAddressByHostName("greenhouse-1.local"), "192.168.1.42");
    assert.match(messages(infoSpy)[1]!, /^MDNS service updated/);
  });

  it("removes a device on a goodbye", () => {
    fake.emit("response", announcement("192.168.1.10"));
    fake.emit("response", announcement("192.168.1.10", 0));

    assert.isEmpty(service.devices);
  });

  it("expires devices that stop responding", () => {
    const infoSpy = sinon.spy(logger, "info");
    fake.emit("response", announcement("192.168.1.10"));

    clock.tick(MDNS_REFRESH_INTERVAL_MS * 2);
    assert.lengthOf(service.devices, 1);

    clock.tick(MDNS_REFRESH_INTERVAL_MS);
    assert.isEmpty(service.devices);
    assert.include(
      messages(infoSpy),
      "MDNS service expired: greenhouse-1 at greenhouse-1.local:80",
    );
  });

  it("keeps devices that answer each query", () => {
    fake.query.callsFake(() => fake.emit("response", announcement("192.168.1.10")));

    clock.tick(MDNS_REFRESH_INTERVAL_MS * 10);

    assert.lengthOf(service.devices, 1);
  });

  it("stops the timer and destroys the socket on dispose", () => {
    service[Symbol.dispose]();

    assert.isTrue(fake.destroy.calledOnce);
    clock.tick(MDNS_REFRESH_INTERVAL_MS * 5);
    assert.isTrue(fake.query.calledOnce);

    fake.emit("response", announcement("192.168.1.10"));
    assert.isEmpty(service.devices);
  });
});
