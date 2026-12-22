import type { ChildProcess } from "child_process";
import fs from "fs";
import { metrics, ObservableResult } from "@opentelemetry/api";
import { DURATION_BUCKETS_SECONDS, OUTCOME_ATTRIBUTE, startDurationTimer } from "./Metrics";
import { SPROOT_SCOPE_NAME } from "./Spans";

export const CHILD_PROCESS_RUN_DURATION_METRIC = "sproot.child_process.run.duration";
export const CHILD_PROCESS_CPU_TIME_METRIC = "sproot.child_process.cpu.time";
export const CHILD_PROCESS_MEMORY_METRIC = "sproot.child_process.memory.usage";
export const CHILD_PROCESS_COMMAND_ATTRIBUTE = "sproot.child_process.command";

export type ChildProcessCommand = "ffmpeg" | "pg_dump" | "pg_restore" | "psql" | "tar";
/** cancelled: Sproot stopped the process itself, such as when a download was closed. */
export type ChildProcessOutcome = "success" | "failure" | "cancelled";

type RunningProcess = { pid: number; command: ChildProcessCommand; cpuSeconds: number };

const SAMPLE_INTERVAL_MS = 1000;
/** Linux reports CPU times in /proc in hundredths of a second on every architecture. */
const CLOCK_TICKS_PER_SECOND = 100;
const BYTES_PER_KIBIBYTE = 1024;

const running = new Set<RunningProcess>();
/** The most memory each command was seen using since memory was last collected. */
const highestMemoryBytes = new Map<ChildProcessCommand, number>();
let sampleTimer: NodeJS.Timeout | undefined;
let exitedCpuSeconds = 0;

/**
 * Records the run time, outcome, CPU time and memory of a process that was just spawned, and
 * returns it. CPU time and memory come from /proc, and are left out on systems without it.
 */
export function trackChildProcess<T extends ChildProcess>(
  command: ChildProcessCommand,
  child: T,
  successCodes: readonly number[] = [0],
): T {
  const elapsedSeconds = startDurationTimer();
  if (child.pid === undefined) {
    child.once("error", () => recordRun(command, elapsedSeconds(), "failure"));
    return child;
  }

  const tracked: RunningProcess = { pid: child.pid, command, cpuSeconds: 0 };
  if (running.size === 0) {
    exitedCpuSeconds = readExitedChildrenCpuSeconds() ?? 0;
    sampleTimer = setInterval(sampleRunningProcesses, SAMPLE_INTERVAL_MS).unref();
  }
  running.add(tracked);

  child.once("exit", (code) => {
    running.delete(tracked);
    if (running.size === 0) {
      clearInterval(sampleTimer);
    }
    recordCpuSinceLastSample(tracked);
    const isSuccess = code !== null && successCodes.includes(code);
    recordRun(
      command,
      elapsedSeconds(),
      isSuccess ? "success" : child.killed ? "cancelled" : "failure",
    );
  });
  return child;
}

/**
 * Observes the memory of child processes each time metrics are collected, as the most each command
 * used since the last collection, so that a run between two collections still shows. Returns a
 * function that stops observing.
 */
export function observeChildProcessMemory(): () => void {
  const memory = metrics
    .getMeter(SPROOT_SCOPE_NAME)
    .createObservableGauge(CHILD_PROCESS_MEMORY_METRIC, {
      description: "The most memory a process run by the server used since the last collection.",
      unit: "By",
    });
  const callback = (result: ObservableResult) => {
    sampleRunningProcesses();
    for (const [command, bytes] of highestMemoryBytes) {
      result.observe(bytes, { [CHILD_PROCESS_COMMAND_ATTRIBUTE]: command });
      highestMemoryBytes.set(command, 0);
    }
  };
  memory.addCallback(callback);
  return () => memory.removeCallback(callback);
}

function sampleRunningProcesses(): void {
  const memoryBytes = new Map<ChildProcessCommand, number>();
  for (const child of running) {
    const cpuSeconds = readCpuSeconds(child.pid);
    if (cpuSeconds !== undefined && cpuSeconds > child.cpuSeconds) {
      recordCpu(child.command, cpuSeconds - child.cpuSeconds);
      child.cpuSeconds = cpuSeconds;
    }
    memoryBytes.set(
      child.command,
      (memoryBytes.get(child.command) ?? 0) + (readMemoryBytes(child.pid) ?? 0),
    );
  }
  for (const [command, bytes] of memoryBytes) {
    highestMemoryBytes.set(command, Math.max(highestMemoryBytes.get(command) ?? 0, bytes));
  }
}

/**
 * Records the CPU time an exited process used after its last sample. Its own /proc entry is gone,
 * but the kernel has added its total to that of the server's exited children.
 */
function recordCpuSinceLastSample(child: RunningProcess): void {
  const total = readExitedChildrenCpuSeconds();
  if (total === undefined) {
    return;
  }
  const unrecorded = total - exitedCpuSeconds - child.cpuSeconds;
  exitedCpuSeconds = total;
  if (unrecorded > 0) {
    recordCpu(child.command, unrecorded);
  }
}

function recordCpu(command: ChildProcessCommand, seconds: number): void {
  metrics
    .getMeter(SPROOT_SCOPE_NAME)
    .createCounter(CHILD_PROCESS_CPU_TIME_METRIC, {
      description: "CPU time used by processes the server runs.",
      unit: "s",
    })
    .add(seconds, { [CHILD_PROCESS_COMMAND_ATTRIBUTE]: command });
}

function recordRun(
  command: ChildProcessCommand,
  durationSeconds: number,
  outcome: ChildProcessOutcome,
): void {
  metrics
    .getMeter(SPROOT_SCOPE_NAME)
    .createHistogram(CHILD_PROCESS_RUN_DURATION_METRIC, {
      description: "Time taken by a process the server ran.",
      unit: "s",
      advice: { explicitBucketBoundaries: DURATION_BUCKETS_SECONDS },
    })
    .record(durationSeconds, {
      [CHILD_PROCESS_COMMAND_ATTRIBUTE]: command,
      [OUTCOME_ATTRIBUTE]: outcome,
    });
}

function readCpuSeconds(pid: number): number | undefined {
  const fields = readStatFields(pid);
  return fields && (Number(fields[11]) + Number(fields[12])) / CLOCK_TICKS_PER_SECOND;
}

function readExitedChildrenCpuSeconds(): number | undefined {
  const fields = readStatFields("self");
  return fields && (Number(fields[13]) + Number(fields[14])) / CLOCK_TICKS_PER_SECOND;
}

/**
 * The fields of /proc/<pid>/stat after the command name, which can itself contain spaces. The
 * first is field 3 in proc(5).
 */
function readStatFields(pid: number | "self"): string[] | undefined {
  const stat = readProcFile(`/proc/${pid}/stat`);
  return stat?.slice(stat.lastIndexOf(")") + 2).split(" ");
}

function readMemoryBytes(pid: number): number | undefined {
  const kibibytes = /^VmRSS:\s+(\d+) kB$/m.exec(readProcFile(`/proc/${pid}/status`) ?? "")?.[1];
  return kibibytes === undefined ? undefined : Number(kibibytes) * BYTES_PER_KIBIBYTE;
}

function readProcFile(path: string): string | undefined {
  try {
    return fs.readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}
