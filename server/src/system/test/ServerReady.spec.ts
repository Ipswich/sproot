import { assert } from "chai";
import * as sinon from "sinon";
import * as winston from "winston";
import { logServerListening } from "../ServerReady";

describe("ServerReady", () => {
  describe("logServerListening", () => {
    let logger: winston.Logger;
    let info: sinon.SinonStub;
    let consoleLog: sinon.SinonStub;

    beforeEach(() => {
      info = sinon.stub();
      logger = { info } as unknown as winston.Logger;
      consoleLog = sinon.stub(console, "log");
    });

    afterEach(() => {
      sinon.restore();
    });

    it("logs the port and the startup time", () => {
      logServerListening(logger, 3000, 2.2049);

      consoleLog.restore();
      assert.isTrue(
        info.calledOnceWith("Sproot server listening on port 3000!", { durationMs: 2205 }),
      );
    });

    it("prints the message to the console", () => {
      logServerListening(logger, 3000, 2.2049);

      consoleLog.restore();
      assert.isTrue(consoleLog.calledOnceWith("Sproot server listening on port 3000!"));
    });

    it("measures the startup time from process start by default", () => {
      logServerListening(logger, 3000);

      consoleLog.restore();
      const fields = info.firstCall.args[1] as { durationMs: number };
      assert.approximately(fields.durationMs, process.uptime() * 1000, 1000);
    });
  });
});
