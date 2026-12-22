import { spawn } from "child_process";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { trackChildProcess } from "../telemetry/ChildProcesses";

type FfmpegOptions = {
  /** Written to ffmpeg's standard input. */
  input?: Readable;
  lowPriority?: boolean;
  signal?: AbortSignal;
};

/** Rejects when ffmpeg cannot be started, is aborted, or exits with an error. */
export async function runFfmpegAsync(args: string[], options: FfmpegOptions = {}): Promise<void> {
  const priority = options.lowPriority ? ["nice", "-n", "19", "ionice", "-c", "3"] : [];
  const [command, ...commandArgs] = [
    ...priority,
    ...["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-y"],
    ...args,
  ];
  const ffmpeg = trackChildProcess(
    "ffmpeg",
    spawn(command!, commandArgs, {
      stdio: ["pipe", "ignore", "pipe"],
      ...(options.signal && { signal: options.signal }),
    }),
  );

  let errorOutput = "";
  ffmpeg.stderr.on("data", (chunk: Buffer) => {
    errorOutput = (errorOutput + chunk.toString()).slice(-1000);
  });
  const finished = new Promise<void>((resolve, reject) => {
    ffmpeg.once("error", reject);
    ffmpeg.once("close", (code, signal) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`ffmpeg exited with ${signal ?? `code ${code}`}: ${errorOutput.trim()}`));
      }
    });
  });

  // An ffmpeg that exits early closes its input. Its exit code reports the failure.
  const written = pipeline(options.input ?? Readable.from([]), ffmpeg.stdin).catch(() => {});
  await finished;
  await written;
}

export function isFfmpegInstalledAsync(): Promise<boolean> {
  return new Promise((resolve) => {
    const ffmpeg = spawn("ffmpeg", ["-version"], { stdio: "ignore" });
    ffmpeg.once("error", () => resolve(false));
    ffmpeg.once("close", (code) => resolve(code === 0));
  });
}
