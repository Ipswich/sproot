import fs from "fs";
import path from "path";
import { Readable } from "stream";
import winston from "winston";
import { TimelapseDay } from "@sproot/common/camera/TimelapseDay";
import { createTimeStampSuffix } from "@sproot/common/utility/Files";
import { CAMERA_TIMELAPSE_ENCODE_SPAN, withRootSpanAsync } from "../telemetry/Spans";
import { getCameraTimelapseDayDirectory, getCameraVideoDirectory } from "./CameraPaths";
import { runFfmpegAsync } from "./Ffmpeg";
import { getJpegSize, ImageSize } from "./JpegSize";
import { TimelapseDateRange } from "./TimelapseArchive";
import TimelapseStorage from "./TimelapseStorage";

export type TimelapseVideoResult =
  | { status: "ready"; stream: Readable; bytes: number; firstDay: string; lastDay: string }
  | { status: "empty" }
  | { status: "busy" };

const FRAMES_PER_SECOND = 30;
const MAX_FRAME: ImageSize = { width: 1920, height: 1080 };
const DAY_VIDEO = /^(\d{4}-\d{2}-\d{2})\.mp4$/;
const IMAGE_TIME = /_(\d{4}-\d{2}-\d{2}-\d{2}-\d{2})\.jpg$/;
const FRAME_SIZE_FILE = "frame-size.json";
const ENCODING_FILE = "encoding.tmp";
const JOIN_LIST_FILE = "join.txt";
const JOINED_FILE = "joined.tmp";

/**
 * A camera's timelapse videos, one per day of images. They share one frame size and encoding, so
 * days are joined without encoding them again.
 */
class TimelapseVideos {
  #cameraId: number;
  #storage: TimelapseStorage;
  #logger: winston.Logger;
  #isEncoding: boolean = false;
  #isJoining: boolean = false;

  constructor(cameraId: number, storage: TimelapseStorage, logger: winston.Logger) {
    this.#cameraId = cameraId;
    this.#storage = storage;
    this.#logger = logger;
  }

  get isJoining(): boolean {
    return this.#isJoining;
  }

  get #directory(): string {
    return getCameraVideoDirectory(this.#cameraId);
  }

  /** Removes files left by a run that was interrupted, and videos whose images are gone. */
  async initializeAsync(): Promise<void> {
    for (const file of [ENCODING_FILE, JOIN_LIST_FILE, JOINED_FILE]) {
      await fs.promises.rm(path.join(this.#directory, file), { force: true });
    }
    await this.removeOrphansAsync();
  }

  /** Every day with images, oldest first. `openDay` is the day that is still getting images. */
  async getDaysAsync(openDay: string | null): Promise<TimelapseDay[]> {
    const days: TimelapseDay[] = [];
    for (const day of await this.#storage.getDaysWithImagesAsync()) {
      if (day === openDay) {
        days.push({ day, video: "recording" });
      } else {
        days.push({ day, video: (await this.#isCurrentAsync(day)) ? "ready" : "pending" });
      }
    }
    return days;
  }

  async encodeDayAsync(day: string, signal?: AbortSignal): Promise<void> {
    this.#isEncoding = true;
    try {
      await withRootSpanAsync(
        CAMERA_TIMELAPSE_ENCODE_SPAN,
        { attributes: { "sproot.camera.id": this.#cameraId, "sproot.timelapse.day": day } },
        () => this.#encodeDayAsync(day, signal),
      );
    } finally {
      this.#isEncoding = false;
    }
  }

  /** The file of a day's finished video, or null when there is none. */
  async getReadyVideoPathAsync(day: string, openDay: string | null): Promise<string | null> {
    return day !== openDay && (await this.#isCurrentAsync(day))
      ? path.resolve(this.#getVideoPath(day))
      : null;
  }

  /** Joins the finished videos in the range. Days without one are left out. */
  async openAsync(
    range: TimelapseDateRange,
    openDay: string | null,
  ): Promise<TimelapseVideoResult> {
    if (this.#isJoining) {
      return { status: "busy" };
    }

    this.#isJoining = true;
    try {
      const days = (await this.getDaysAsync(openDay))
        .filter(({ day, video }) => video === "ready" && isInRange(day, range))
        .map(({ day }) => day);
      if (days.length === 0) {
        return { status: "empty" };
      }
      return {
        status: "ready",
        ...(await this.#joinAsync(days)),
        firstDay: days[0]!,
        lastDay: days.at(-1)!,
      };
    } finally {
      this.#isJoining = false;
    }
  }

  async removeOrphansAsync(): Promise<void> {
    if (!fs.existsSync(this.#directory)) {
      return;
    }

    const days = new Set(await this.#storage.getDayNamesAsync());
    let hasVideos = false;
    for (const file of await fs.promises.readdir(this.#directory)) {
      const day = DAY_VIDEO.exec(file)?.[1];
      if (day === undefined) {
        continue;
      }
      if (days.has(day)) {
        hasVideos = true;
      } else {
        await fs.promises.rm(path.join(this.#directory, file), { force: true });
      }
    }

    // With no videos left to match, the next one can use the camera's current shape.
    if (!hasVideos && !this.#isEncoding) {
      await fs.promises.rm(path.join(this.#directory, FRAME_SIZE_FILE), { force: true });
    }
  }

  #getVideoPath(day: string): string {
    return path.join(this.#directory, `${day}.mp4`);
  }

  /**
   * A video carries the modified time its day's directory had when it was encoded. Adding or
   * removing an image changes the directory's, which marks the video as out of date.
   */
  async #isCurrentAsync(day: string): Promise<boolean> {
    try {
      const [images, video] = await Promise.all([
        fs.promises.stat(getCameraTimelapseDayDirectory(this.#cameraId, day)),
        fs.promises.stat(this.#getVideoPath(day)),
      ]);
      return toSeconds(images.mtime) === toSeconds(video.mtime);
    } catch {
      return false;
    }
  }

  async #encodeDayAsync(day: string, signal?: AbortSignal): Promise<void> {
    const imageDirectory = getCameraTimelapseDayDirectory(this.#cameraId, day);
    const { mtime } = await fs.promises.stat(imageDirectory);
    const images = await getImagesByTimeAsync(imageDirectory);

    await fs.promises.mkdir(this.#directory, { recursive: true });
    const { width, height } = await this.#getFrameSizeAsync(images);
    const encodingPath = path.join(this.#directory, ENCODING_FILE);
    const startTime = Date.now();
    try {
      await runFfmpegAsync(
        [
          ...["-threads", "1", "-f", "image2pipe", "-c:v", "mjpeg"],
          ...["-framerate", String(FRAMES_PER_SECOND), "-i", "pipe:0"],
          ...["-filter_threads", "1", "-vf", createFrameFilter({ width, height })],
          ...["-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-threads", "1"],
          // With B-frames, a video of one or two images overlaps the next one when they are joined.
          ...["-bf", "0"],
          ...["-video_track_timescale", "30000", "-f", "mp4", encodingPath],
        ],
        {
          input: Readable.from(readImagesAsync(images)),
          lowPriority: true,
          ...(signal && { signal }),
        },
      );

      if (!fs.existsSync(imageDirectory)) {
        return;
      }
      await fs.promises.utimes(encodingPath, mtime, mtime);
      await fs.promises.rename(encodingPath, this.#getVideoPath(day));
      this.#logger.info(`Encoded timelapse video for ${day} from ${images.length} images`, {
        "sproot.camera.id": this.#cameraId,
        "sproot.timelapse.encode.duration_seconds": (Date.now() - startTime) / 1000,
      });
    } finally {
      await fs.promises.rm(encodingPath, { force: true });
    }
  }

  /** The size the camera's first video used, or one that fits its first readable image. */
  async #getFrameSizeAsync(images: string[]): Promise<ImageSize> {
    const frameSizePath = path.join(this.#directory, FRAME_SIZE_FILE);
    if (fs.existsSync(frameSizePath)) {
      return JSON.parse(await fs.promises.readFile(frameSizePath, "utf8")) as ImageSize;
    }

    for await (const image of readImagesAsync(images)) {
      const imageSize = getJpegSize(image);
      if (imageSize) {
        const frameSize = fitFrame(imageSize);
        await fs.promises.writeFile(frameSizePath, JSON.stringify(frameSize));
        return frameSize;
      }
    }
    throw new Error("No readable images to encode");
  }

  async #joinAsync(days: string[]): Promise<{ stream: Readable; bytes: number }> {
    const listPath = path.join(this.#directory, JOIN_LIST_FILE);
    const joinedPath = path.join(this.#directory, JOINED_FILE);
    try {
      await fs.promises.writeFile(listPath, days.map((day) => `file ${day}.mp4\n`).join(""));
      await runFfmpegAsync([
        ...["-xerror", "-f", "concat", "-safe", "0", "-i", listPath],
        ...["-c", "copy", "-movflags", "+faststart", "-f", "mp4", joinedPath],
      ]);
      // The open file stays readable after it is deleted, so a dropped download leaves nothing.
      const file = await fs.promises.open(joinedPath);
      const { size } = await file.stat();
      return { stream: file.createReadStream(), bytes: size };
    } finally {
      await fs.promises.rm(listPath, { force: true });
      await fs.promises.rm(joinedPath, { force: true });
    }
  }
}

/**
 * Paths of a day's images, oldest first. Names start with the camera's name, which can change
 * during the day, so they are ordered by the time they end with.
 */
async function getImagesByTimeAsync(directory: string): Promise<string[]> {
  const files = (await fs.promises.readdir(directory)).filter((file) => file.endsWith(".jpg"));
  const images = await Promise.all(
    files.map(async (file) => {
      const image = path.join(directory, file);
      const time = IMAGE_TIME.exec(file)?.[1] ?? (await getModifiedTimeStampAsync(image));
      return { image, sortKey: `${time}/${file}` };
    }),
  );
  return images.sort((a, b) => (a.sortKey < b.sortKey ? -1 : 1)).map(({ image }) => image);
}

/** Empty when the file was removed since it was listed. */
async function getModifiedTimeStampAsync(filePath: string): Promise<string> {
  const stats = await fs.promises.stat(filePath).catch(() => null);
  return stats ? createTimeStampSuffix(stats.mtime) : "";
}

/** Skips images that are empty or were removed since they were listed. */
async function* readImagesAsync(images: string[]): AsyncGenerator<Buffer> {
  for (const image of images) {
    const contents = await fs.promises.readFile(image).catch(() => null);
    if (contents && contents.length > 0) {
      yield contents;
    }
  }
}

/** H.264 needs even dimensions. */
function fitFrame({ width, height }: ImageSize): ImageSize {
  const scale = Math.min(1, MAX_FRAME.width / width, MAX_FRAME.height / height);
  const toEven = (length: number) => Math.max(2, Math.round((length * scale) / 2) * 2);
  return { width: toEven(width), height: toEven(height) };
}

/** Fits an image of any shape into the frame, and converts JPEG colors to those of HD video. */
function createFrameFilter({ width, height }: ImageSize): string {
  return [
    `scale=${width}:${height}:force_original_aspect_ratio=decrease:in_color_matrix=bt601:out_color_matrix=bt709:out_range=tv`,
    `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2`,
    "setsar=1",
    "format=yuv420p",
  ].join(",");
}

function isInRange(day: string, { from, to }: TimelapseDateRange): boolean {
  return (from === undefined || day >= from) && (to === undefined || day <= to);
}

function toSeconds(date: Date): number {
  return Math.floor(date.getTime() / 1000);
}

export default TimelapseVideos;
