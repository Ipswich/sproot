import { assert } from "chai";
import express from "express";
import { AddressInfo } from "net";
import { listenForRequests } from "../ServerListen";

describe("ServerListen", () => {
  const originalAddress = process.env["LISTEN_ADDRESS"];

  afterEach(() => {
    if (originalAddress === undefined) {
      delete process.env["LISTEN_ADDRESS"];
    } else {
      process.env["LISTEN_ADDRESS"] = originalAddress;
    }
  });

  async function getListeningAddressAsync(): Promise<string> {
    return new Promise((resolve, reject) => {
      const server = listenForRequests(express(), 0, (error) => {
        if (error) {
          reject(error);
          return;
        }
        const { address } = server.address() as AddressInfo;
        server.close(() => resolve(address));
      });
    });
  }

  it("listens only on the configured address", async () => {
    process.env["LISTEN_ADDRESS"] = "127.0.0.1";
    assert.equal(await getListeningAddressAsync(), "127.0.0.1");
  });

  it("listens on every interface when no address is configured", async () => {
    delete process.env["LISTEN_ADDRESS"];
    assert.include(["::", "0.0.0.0"], await getListeningAddressAsync());

    process.env["LISTEN_ADDRESS"] = " ";
    assert.include(["::", "0.0.0.0"], await getListeningAddressAsync());
  });

  it("reports an address this machine does not have", async () => {
    process.env["LISTEN_ADDRESS"] = "192.0.2.1";
    let failure: NodeJS.ErrnoException | undefined;
    try {
      await getListeningAddressAsync();
    } catch (error) {
      failure = error as NodeJS.ErrnoException;
    }
    assert.equal(failure?.code, "EADDRNOTAVAIL");
  });
});
