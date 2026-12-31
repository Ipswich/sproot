import fs from "fs";
import { Express } from "express";
import { Server } from "http";
import { AddressInfo } from "net";
import { Pca9685Driver } from "pca9685";
import * as sinon from "sinon";
import { Client } from "tplink-smarthome-api";
import mainAsync, { gracefulHaltAsync } from "../program";
import { checkResponses } from "./responseChecks";

let server: Server;
let app: Express;
let baseUrl: string;
/** Tests announce TP-Link devices by emitting its events. */
let tplinkClient: Client;
let responseMismatches = new Set<string>();
before(async function () {
  this.timeout(0);
  process.env["NODE_ENV"] = "test";

  // Keeps the tests away from the PCA9685 hardware.
  sinon.stub(Pca9685Driver.prototype, "setDutyCycle").callsFake((...args) => {
    const callback = args[3];
    if (typeof callback === "function") {
      callback(undefined);
    }
  });

  // Keeps the tests away from the TP-Link devices on the network.
  const startDiscovery = sinon.stub(Client.prototype, "startDiscovery").returnsThis();

  await fs.promises.mkdir("images/1/timelapse", { recursive: true });
  await fs.promises.mkdir("images/1/archive", { recursive: true });
  await fs.promises.mkdir("backups", { recursive: true });

  await fs.promises.writeFile(
    "images/1/latest.jpg",
    "This is a test image file for the latest image endpoint.",
  );

  await fs.promises.writeFile(
    "images/1/timelapse/test-1.jpg",
    "This is a test image file for the archive regeneration endpoint.",
  );
  await fs.promises.writeFile(
    "images/1/timelapse/test-2.jpg",
    "This is a test image file for the archive regeneration endpoint.",
  );

  await fs.promises.writeFile(
    "images/1/archive/timelapse.tar",
    "This is a test tar file for the timelapse archive endpoint.",
  );

  await fs.promises.writeFile("backups/test-backup.sproot", "This is a test backup file.");

  app = await mainAsync();
  tplinkClient = startDiscovery.firstCall.thisValue as Client;
  const { checkedApp, mismatches } = checkResponses(app);
  responseMismatches = mismatches;
  server = checkedApp.listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
  console.log(`Listening on port ${address.port}`);
});

after(async () => {
  // When setup fails, mainAsync has already released what it opened and there is no server.
  if (app && server) {
    await gracefulHaltAsync(server, app, async () => {});
  }
  sinon.restore();
  console.log("Server closed!");
});

after("responses match the OpenAPI spec", () => {
  if (responseMismatches.size > 0) {
    throw new Error(
      `Responses differ from the spec in api_spec:\n${[...responseMismatches].sort().join("\n")}`,
    );
  }
});

export { app, server, baseUrl, tplinkClient };
