import { AddressInfo, createServer, Server, Socket } from "net";
import { assert } from "chai";
import * as sinon from "sinon";
import { decryptWithHeader, encryptWithHeader } from "tplink-smarthome-crypto";
import { NoAnswerError, TPLinkConnection } from "../TPLinkConnection";

describe("TPLinkConnection.ts tests", function () {
  let server: Server;
  let connection: TPLinkConnection;
  let sockets: Socket[];
  let received: string[];
  let onMessage: (socket: Socket, message: string) => void;

  const answer = (socket: Socket, message: string) =>
    socket.write(encryptWithHeader(`re:${message}`));

  beforeEach(async () => {
    sockets = [];
    received = [];
    onMessage = answer;
    server = createServer((socket) => {
      sockets.push(socket);
      socket.on("error", () => {});
      socket.on("data", (data) => {
        const message = decryptWithHeader(data).toString("utf8");
        received.push(message);
        onMessage(socket, message);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    connection = new TPLinkConnection("127.0.0.1", (server.address() as AddressInfo).port);
  });

  afterEach(async () => {
    await connection.closeAsync();
    sockets.forEach((socket) => socket.destroy());
    await new Promise((resolve) => server.close(resolve));
  });

  const rejectionOf = (promise: Promise<string>): Promise<unknown> =>
    promise.then(
      () => undefined,
      (error: unknown) => error,
    );

  it("sends one command at a time over one connection, power changes first", async function () {
    let waiting = 0;
    let mostWaiting = 0;
    onMessage = (socket, message) => {
      mostWaiting = Math.max(mostWaiting, ++waiting);
      setTimeout(() => {
        waiting--;
        answer(socket, message);
      }, 5);
    };

    const responses = await Promise.all([
      connection.sendAsync("read 1", 500, false),
      connection.sendAsync("read 2", 500, false),
      connection.sendAsync("switch 1", 500, true),
      connection.sendAsync("switch 2", 500, true),
    ]);

    assert.deepEqual(received, ["read 1", "switch 1", "switch 2", "read 2"]);
    assert.deepEqual(responses, ["re:read 1", "re:read 2", "re:switch 1", "re:switch 2"]);
    assert.equal(mostWaiting, 1);
    assert.lengthOf(sockets, 1);
  });

  it("puts an answer together that arrives in parts", async function () {
    onMessage = (socket, message) => {
      const response = encryptWithHeader(`re:${message}`);
      socket.write(response.subarray(0, 2));
      setTimeout(() => socket.write(response.subarray(2, 7)), 10);
      setTimeout(() => socket.write(response.subarray(7)), 20);
    };

    assert.equal(await connection.sendAsync("read", 500, false), "re:read");
  });

  it("closes the connection when it is idle, and opens another for the next command", async function () {
    await connection.sendAsync("first", 500, false);
    await new Promise((resolve) => sockets[0]!.once("close", resolve));

    await connection.sendAsync("second", 500, false);

    assert.lengthOf(sockets, 2);
  });

  it("sends a command again when the device closed the connection it was reusing", async function () {
    await connection.sendAsync("first", 500, false);
    onMessage = (socket, message) => {
      if (socket === sockets[0]) {
        socket.destroy();
      } else {
        answer(socket, message);
      }
    };

    assert.equal(await connection.sendAsync("second", 500, false), "re:second");
    assert.deepEqual(received, ["first", "second", "second"]);
    assert.isFalse(connection.isSilent);
  });

  it("does not repeat a command on a connection that was new", async function () {
    onMessage = (socket) => socket.destroy();

    assert.instanceOf(await rejectionOf(connection.sendAsync("read", 500, false)), NoAnswerError);
    assert.lengthOf(received, 1);
    assert.isTrue(connection.isSilent);
  });

  it("goes on with a new connection after a timeout", async function () {
    onMessage = (socket, message) => {
      if (message !== "lost") {
        answer(socket, message);
      }
    };

    const lost = rejectionOf(connection.sendAsync("lost", 50, false));
    const next = connection.sendAsync("next", 500, false);

    assert.instanceOf(await lost, NoAnswerError);
    assert.equal(await next, "re:next");
    assert.lengthOf(sockets, 2);
    assert.isFalse(connection.isSilent);
  });

  it("fails when nothing listens at the address", async function () {
    const { port } = server.address() as AddressInfo;
    await new Promise((resolve) => server.close(resolve));
    const unreachable = new TPLinkConnection("127.0.0.1", port);

    assert.instanceOf(await rejectionOf(unreachable.sendAsync("read", 500, false)), NoAnswerError);
    await unreachable.closeAsync();
  });

  it("sends the waiting commands before it closes", async function () {
    const responses = [
      connection.sendAsync("first", 500, true),
      connection.sendAsync("second", 500, true),
    ];

    await connection.closeAsync();

    assert.deepEqual(received, ["first", "second"]);
    assert.deepEqual(await Promise.all(responses), ["re:first", "re:second"]);
  });

  describe("claimRetry", function () {
    it("allows one retry per interval while the device is silent", async function () {
      const clock = sinon.useFakeTimers({ now: 100_000, toFake: ["Date"] });
      onMessage = () => {};
      await rejectionOf(connection.sendAsync("switch", 20, true));
      const failedAt = Date.now();

      clock.tick(4999);
      assert.isFalse(connection.claimRetry(failedAt));
      clock.tick(1);
      assert.isTrue(connection.claimRetry(failedAt));
      assert.isFalse(connection.claimRetry(failedAt));
      clock.tick(5000);
      assert.isTrue(connection.claimRetry(failedAt));
    });

    it("allows every retry once the device answers again", async function () {
      sinon.useFakeTimers({ now: 100_000, toFake: ["Date"] });
      onMessage = () => {};
      await rejectionOf(connection.sendAsync("switch", 20, true));
      const failedAt = Date.now();
      onMessage = answer;
      await connection.sendAsync("read", 500, false);

      assert.isTrue(connection.claimRetry(failedAt));
      assert.isTrue(connection.claimRetry(failedAt));
    });

    it("still waits when the device answered the change with an error", async function () {
      await connection.sendAsync("switch", 500, true);

      assert.isFalse(connection.claimRetry(Date.now()));
    });
  });
});
