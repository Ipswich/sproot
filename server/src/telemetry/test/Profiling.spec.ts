import { assert } from "chai";
import * as sinon from "sinon";
import {
  getProfilingConfig,
  isProfilingEnabled,
  loadPyroscopeAsync,
  Profiling,
  PyroscopeClient,
  startProfilingAsync,
} from "../Profiling";
import { DEFAULT_SERVICE_NAME } from "../Telemetry";

const SERVER_ADDRESS = "http://pyroscope.invalid:4040";

function createStubClient() {
  return {
    init: sinon.stub(),
    start: sinon.stub(),
    stop: sinon.stub().resolves(),
  } satisfies PyroscopeClient;
}

describe("Profiling", () => {
  afterEach(() => {
    sinon.restore();
  });

  describe("isProfilingEnabled", () => {
    it("is enabled when a Pyroscope server is set outside of test", () => {
      assert.isTrue(
        isProfilingEnabled({ NODE_ENV: "production", PYROSCOPE_SERVER_ADDRESS: SERVER_ADDRESS }),
      );
      assert.isTrue(isProfilingEnabled({ PYROSCOPE_SERVER_ADDRESS: SERVER_ADDRESS }));
    });

    it("is disabled when no Pyroscope server is set", () => {
      assert.isFalse(isProfilingEnabled({ NODE_ENV: "production" }));
      assert.isFalse(isProfilingEnabled({ PYROSCOPE_SERVER_ADDRESS: "  " }));
    });

    it("is disabled under test", () => {
      assert.isFalse(
        isProfilingEnabled({ NODE_ENV: "TEST", PYROSCOPE_SERVER_ADDRESS: SERVER_ADDRESS }),
      );
    });

    it("does not depend on the OTLP endpoint", () => {
      assert.isFalse(isProfilingEnabled({ OTEL_EXPORTER_OTLP_ENDPOINT: "http://otlp.invalid" }));
    });
  });

  describe("getProfilingConfig", () => {
    it("uses the service name and environment of the other signals", () => {
      const config = getProfilingConfig({
        NODE_ENV: "production",
        PYROSCOPE_SERVER_ADDRESS: ` ${SERVER_ADDRESS} `,
      });

      assert.equal(config.appName, DEFAULT_SERVICE_NAME);
      assert.equal(config.serverAddress, SERVER_ADDRESS);
      assert.deepEqual(config.tags, { "deployment.environment.name": "production" });
    });

    it("takes the service name from OTEL_SERVICE_NAME", () => {
      const config = getProfilingConfig({
        OTEL_SERVICE_NAME: "greenhouse-2",
        PYROSCOPE_SERVER_ADDRESS: SERVER_ADDRESS,
      });

      assert.equal(config.appName, "greenhouse-2");
    });

    it("leaves out the environment tag when NODE_ENV is not set", () => {
      assert.deepEqual(getProfilingConfig({ PYROSCOPE_SERVER_ADDRESS: SERVER_ADDRESS }).tags, {});
    });

    it("records CPU time with the wall time profile", () => {
      const config = getProfilingConfig({ PYROSCOPE_SERVER_ADDRESS: SERVER_ADDRESS });

      assert.isTrue(config.wall?.collectCpuTime);
    });

    it("names dependency frames by their path inside the package", () => {
      assert.isTrue(getProfilingConfig({ PYROSCOPE_SERVER_ADDRESS: SERVER_ADDRESS }).shortenPaths);
    });
  });

  describe("startProfilingAsync", () => {
    it("does not load the client when profiling is disabled", async () => {
      const loadClientAsync = sinon.stub().resolves(createStubClient());

      assert.isUndefined(await startProfilingAsync({ NODE_ENV: "production" }, loadClientAsync));
      assert.isTrue(loadClientAsync.notCalled);
    });

    it("configures the client before starting it", async () => {
      const client = createStubClient();
      const env = { NODE_ENV: "production", PYROSCOPE_SERVER_ADDRESS: SERVER_ADDRESS };

      const result = await startProfilingAsync(env, async () => client);

      assert.isTrue(client.init.calledOnceWith(getProfilingConfig(env)));
      assert.isTrue(client.start.calledOnce);
      assert.isTrue(client.start.calledAfter(client.init));
      assert.instanceOf(result && "profiling" in result && result.profiling, Profiling);
    });

    it("stops the client and reports the server it sends to", async () => {
      const client = createStubClient();

      const result = await startProfilingAsync(
        { PYROSCOPE_SERVER_ADDRESS: SERVER_ADDRESS },
        async () => client,
      );
      assert.isTrue(result && "profiling" in result);
      const profiling = (result as { profiling: Profiling }).profiling;
      await profiling.stopAsync();

      assert.equal(profiling.serverAddress, SERVER_ADDRESS);
      assert.isTrue(client.stop.calledOnce);
    });

    it("returns the error when the client cannot be loaded", async () => {
      const error = new Error("No native build was found");

      const result = await startProfilingAsync(
        { PYROSCOPE_SERVER_ADDRESS: SERVER_ADDRESS },
        sinon.stub().rejects(error),
      );

      assert.deepEqual(result, { error });
    });

    it("returns the error and does not start when the client rejects its configuration", async () => {
      const client = createStubClient();
      const error = new Error("invalid config");
      client.init.throws(error);

      const result = await startProfilingAsync(
        { PYROSCOPE_SERVER_ADDRESS: SERVER_ADDRESS },
        async () => client,
      );

      assert.deepEqual(result, { error });
      assert.isTrue(client.start.notCalled);
    });
  });

  describe("loadPyroscopeAsync", () => {
    it("loads the Pyroscope client", async () => {
      const client = await loadPyroscopeAsync();

      assert.isFunction(client.init);
      assert.isFunction(client.start);
      assert.isFunction(client.stop);
    });
  });
});
