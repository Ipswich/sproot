import { assert } from "chai";
import { once } from "events";
import { createServer, IncomingMessage, Server, ServerResponse } from "http";
import { AddressInfo } from "net";
import { generateInterserviceAuthenticationToken } from "@sproot/common/utility/InterserviceAuthentication";
import { createCameraRequestHeaders } from "../CameraRequestHeaders";

describe("CameraRequestHeaders", () => {
  const originalKey = process.env["INTERSERVICE_AUTHENTICATION_KEY"];
  const servers: Server[] = [];

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env["INTERSERVICE_AUTHENTICATION_KEY"];
    } else {
      process.env["INTERSERVICE_AUTHENTICATION_KEY"] = originalKey;
    }
    servers.splice(0).forEach((server) => {
      server.closeAllConnections();
      server.close();
    });
  });

  async function startAsync(
    handler: (request: IncomingMessage, response: ServerResponse) => void,
  ): Promise<string> {
    const server = createServer(handler).listen(0, "127.0.0.1");
    servers.push(server);
    await once(server, "listening");
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  it("carries a token made from the key, and never the key itself", () => {
    process.env["INTERSERVICE_AUTHENTICATION_KEY"] = "shared key";
    const { Authorization } = createCameraRequestHeaders();
    assert.equal(Authorization, `Bearer ${generateInterserviceAuthenticationToken("shared key")}`);
    assert.notInclude(Authorization, "shared key");
  });

  it("is empty without a key", () => {
    delete process.env["INTERSERVICE_AUTHENTICATION_KEY"];
    assert.deepEqual(createCameraRequestHeaders(), {});
    process.env["INTERSERVICE_AUTHENTICATION_KEY"] = "";
    assert.deepEqual(createCameraRequestHeaders(), {});
  });

  it("does not follow a redirect to another origin", async () => {
    process.env["INTERSERVICE_AUTHENTICATION_KEY"] = "shared key";
    const received: Record<string, string | undefined> = {};
    const other = await startAsync((request, response) => {
      received["other"] = request.headers.authorization;
      response.end();
    });
    const camera = await startAsync((request, response) => {
      received["camera"] = request.headers.authorization;
      response.writeHead(302, { Location: other }).end();
    });
    const headers = createCameraRequestHeaders();

    const response = await fetch(camera, { method: "GET", headers });
    await response.text();

    assert.equal(received["camera"], headers["Authorization"]);
    assert.property(received, "other");
    assert.isUndefined(received["other"]);
  });
});
