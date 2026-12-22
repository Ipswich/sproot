import { assert } from "chai";
import { ChildProcess, spawn } from "child_process";
import { once } from "events";
import { existsSync } from "fs";
import { Histogram } from "@opentelemetry/sdk-metrics";
import {
  CHILD_PROCESS_COMMAND_ATTRIBUTE,
  CHILD_PROCESS_CPU_TIME_METRIC,
  CHILD_PROCESS_MEMORY_METRIC,
  CHILD_PROCESS_RUN_DURATION_METRIC,
  observeChildProcessMemory,
  trackChildProcess,
} from "../ChildProcesses";
import { InMemoryTelemetry } from "./InMemoryTelemetry";

const BUSY_LOOP = "const end = Date.now() + 300; while (Date.now() < end);";

function spawnNode(script: string): ChildProcess {
  return spawn(process.execPath, ["-e", script], { stdio: ["pipe", "ignore", "ignore"] });
}

describe("ChildProcesses", () => {
  let telemetry: InMemoryTelemetry;

  beforeEach(() => {
    telemetry = new InMemoryTelemetry();
    telemetry.register();
  });

  afterEach(async () => {
    await telemetry.unregisterAsync();
  });

  function getRunsAsync() {
    return telemetry.getHistogramCountsAsync(CHILD_PROCESS_RUN_DURATION_METRIC);
  }

  function run(command: string, outcome: string) {
    return { "sproot.child_process.command": command, "sproot.outcome": outcome, count: 1 };
  }

  it("records the run time and outcome of each command", async () => {
    const succeeded = trackChildProcess("tar", spawnNode(""));
    const failed = trackChildProcess("pg_dump", spawnNode("process.exit(3)"));
    await Promise.all([once(succeeded, "close"), once(failed, "close")]);

    assert.sameDeepMembers(await getRunsAsync(), [
      run("tar", "success"),
      run("pg_dump", "failure"),
    ]);
    const [point] = await telemetry.getDataPointsAsync<Histogram>(
      CHILD_PROCESS_RUN_DURATION_METRIC,
    );
    assert.isAbove(point!.value.sum ?? 0, 0);
  });

  it("counts other exit codes as a success when the command allows them", async () => {
    const child = trackChildProcess("tar", spawnNode("process.exit(1)"), [0, 1]);
    await once(child, "close");

    assert.deepEqual(await getRunsAsync(), [run("tar", "success")]);
  });

  it("records a process that Sproot stopped as cancelled", async () => {
    const child = trackChildProcess("tar", spawnNode("process.stdin.resume()"));
    child.kill();
    await once(child, "close");

    assert.deepEqual(await getRunsAsync(), [run("tar", "cancelled")]);
  });

  it("records a process that something else killed as a failure", async () => {
    const child = trackChildProcess("ffmpeg", spawnNode("process.stdin.resume()"));
    process.kill(child.pid!, "SIGKILL");
    await once(child, "close");

    assert.deepEqual(await getRunsAsync(), [run("ffmpeg", "failure")]);
  });

  it("records a command that cannot be started as a failure, and leaves its error to the caller", async () => {
    const child = trackChildProcess("psql", spawn("sproot-no-such-command"));
    const [error] = await once(child, "error").catch((e: unknown) => [e]);

    assert.include((error as Error).message, "ENOENT");
    assert.deepEqual(await getRunsAsync(), [run("psql", "failure")]);
  });

  describe("on Linux", () => {
    before(function () {
      if (!existsSync("/proc/self/stat")) {
        this.skip();
      }
    });

    it("records the CPU time of a process that exits before it is sampled", async () => {
      const child = trackChildProcess("ffmpeg", spawnNode(BUSY_LOOP));
      await once(child, "close");

      const cpu = await getCpuAsync();
      assert.isAbove(cpu["ffmpeg"] ?? 0, 0.1);
      assert.isBelow(cpu["ffmpeg"] ?? 0, 5);
    });

    it("counts CPU time once when a process is sampled while it runs", async () => {
      const stopObserving = observeChildProcessMemory();
      try {
        const child = trackChildProcess(
          "ffmpeg",
          spawnNode(`${BUSY_LOOP} process.stdin.resume();`),
        );
        let sampled = 0;
        let previous = -1;
        while (sampled < 0.1 || sampled > previous) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          previous = sampled;
          sampled = (await getCpuAsync())["ffmpeg"] ?? 0;
        }
        child.stdin!.end();
        await once(child, "close");

        const total = (await getCpuAsync())["ffmpeg"]!;
        assert.isAtLeast(total, sampled);
        assert.isBelow(total, sampled * 1.5);
      } finally {
        stopObserving();
      }
    });

    it("reports the memory of a running process, and 0 once it has exited", async () => {
      const stopObserving = observeChildProcessMemory();
      try {
        const child = trackChildProcess("pg_dump", spawnNode("process.stdin.resume()"));
        const whileRunning = await getMemoryAsync();
        child.stdin!.end();
        await once(child, "close");
        await getMemoryAsync();

        assert.isAbove(whileRunning["pg_dump"] ?? 0, 0);
        assert.equal((await getMemoryAsync())["pg_dump"], 0);
      } finally {
        stopObserving();
      }
    });

    function getCpuAsync() {
      return telemetry.getSumValuesAsync(
        CHILD_PROCESS_CPU_TIME_METRIC,
        CHILD_PROCESS_COMMAND_ATTRIBUTE,
      );
    }

    function getMemoryAsync() {
      return telemetry.getSumValuesAsync(
        CHILD_PROCESS_MEMORY_METRIC,
        CHILD_PROCESS_COMMAND_ATTRIBUTE,
      );
    }
  });
});
