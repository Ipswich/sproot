import { assert } from "chai";
import fs from "fs";
import os from "os";
import path from "path";
import { buffer } from "stream/consumers";
import winston from "winston";
import * as Constants from "@sproot/common/utility/Constants";
import { getCameraTimelapseDayDirectory, getCameraVideoDirectory } from "../CameraPaths";
import TimelapseStorage from "../TimelapseStorage";
import TimelapseVideos from "../TimelapseVideos";

/** Records its arguments, then writes its input, or the videos listed for joining, to the output. */
const FAKE_FFMPEG = `
for last; do :; done
echo "$*" >> "$FAKE_FFMPEG_LOG"
case "$*" in
  *"-f concat"*) dir=$(dirname "$last"); sed "s,^file ,$dir/," "$dir/join.txt" | xargs cat > "$last" ;;
  *) cat > "$last" ;;
esac
`;

function createJpeg(width: number, height: number): Buffer {
  const jpeg = Buffer.from("ffd8ffc0000b08000000000101110000", "hex");
  jpeg.writeUInt16BE(height, 7);
  jpeg.writeUInt16BE(width, 9);
  return jpeg;
}

describe("TimelapseVideos.ts tests", function () {
  const originalImageDirectory = Constants.IMAGE_DIRECTORY;
  const originalPath = process.env["PATH"];
  const directory = () => getCameraVideoDirectory(1);
  let tempDir: string;
  let logPath: string;
  let videos: TimelapseVideos;

  beforeEach(function () {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "timelapse-videos-test-"));
    logPath = path.join(tempDir, "ffmpeg.log");
    Object.defineProperty(Constants, "IMAGE_DIRECTORY", { value: tempDir, configurable: true });
    process.env["FAKE_FFMPEG_LOG"] = logPath;
    replaceFfmpeg(FAKE_FFMPEG);
    const logger = winston.createLogger({ silent: true });
    videos = new TimelapseVideos(1, new TimelapseStorage(1, logger), logger);
  });

  afterEach(function () {
    process.env["PATH"] = originalPath;
    delete process.env["FAKE_FFMPEG_LOG"];
    Object.defineProperty(Constants, "IMAGE_DIRECTORY", {
      value: originalImageDirectory,
      configurable: true,
    });
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  function replaceFfmpeg(script: string): void {
    const bin = path.join(tempDir, "bin");
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, "ffmpeg"), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    process.env["PATH"] = `${bin}:${originalPath}`;
  }

  function addImage(day: string, name: string, contents: Buffer = createJpeg(1280, 720)): void {
    const dayDirectory = getCameraTimelapseDayDirectory(1, day);
    fs.mkdirSync(dayDirectory, { recursive: true });
    fs.writeFileSync(path.join(dayDirectory, name), contents);
  }

  function addVideoOf(day: string, contents: string): void {
    addImage(day, "a.jpg");
    fs.mkdirSync(directory(), { recursive: true });
    const video = path.join(directory(), `${day}.mp4`);
    fs.writeFileSync(video, contents);
    const { mtime } = fs.statSync(getCameraTimelapseDayDirectory(1, day));
    fs.utimesSync(video, mtime, mtime);
  }

  function getFfmpegRuns(): string[] {
    return fs.existsSync(logPath) ? fs.readFileSync(logPath, "utf8").trim().split("\n") : [];
  }

  async function assertRejectsAsync(promise: Promise<unknown>, message: RegExp): Promise<void> {
    const error = await promise.then(
      () => null,
      (e: Error) => e,
    );
    assert.match(error?.message ?? "resolved", message);
  }

  it("encodes a day's images in order, skipping empty ones", async function () {
    const [first, second] = [createJpeg(1280, 720), createJpeg(640, 480)];
    addImage("2026-03-01", "cam_2026-03-01-08-10.jpg", second);
    addImage("2026-03-01", "cam_2026-03-01-08-00.jpg", first);
    addImage("2026-03-01", "cam_2026-03-01-08-05.jpg", Buffer.alloc(0));
    addImage("2026-03-01", "notes.txt");
    assert.deepEqual(await videos.getDaysAsync(null), [{ day: "2026-03-01", video: "pending" }]);

    await videos.encodeDayAsync("2026-03-01");

    const video = fs.readFileSync(path.join(directory(), "2026-03-01.mp4"));
    assert.isTrue(video.equals(Buffer.concat([first, second])));
    assert.deepEqual(await videos.getDaysAsync(null), [{ day: "2026-03-01", video: "ready" }]);
    assert.sameMembers(fs.readdirSync(directory()), ["2026-03-01.mp4", "frame-size.json"]);
  });

  it("orders images by the time they were taken when the camera was renamed that day", async function () {
    const images = [createJpeg(1280, 720), createJpeg(640, 480), createJpeg(320, 240)];
    addImage("2026-03-01", "Tent_2026-03-01-08-00.jpg", images[0]);
    addImage("2026-03-01", "Greenhouse_2026-03-01-12-05.jpg", images[1]);
    addImage("2026-03-01", "added-by-hand.jpg", images[2]);
    const modified = new Date(2026, 2, 1, 18, 0);
    const byHand = path.join(getCameraTimelapseDayDirectory(1, "2026-03-01"), "added-by-hand.jpg");
    fs.utimesSync(byHand, modified, modified);

    await videos.encodeDayAsync("2026-03-01");

    const video = fs.readFileSync(path.join(directory(), "2026-03-01.mp4"));
    assert.isTrue(video.equals(Buffer.concat(images)));
  });

  it("finds a day's video only when it is finished and up to date", async function () {
    addVideoOf("2026-03-01", "video");
    addImage("2026-03-02", "a.jpg");
    const video = path.resolve(directory(), "2026-03-01.mp4");

    assert.equal(await videos.getReadyVideoPathAsync("2026-03-01", null), video);
    assert.isNull(await videos.getReadyVideoPathAsync("2026-03-01", "2026-03-01"));
    assert.isNull(await videos.getReadyVideoPathAsync("2026-03-02", null));
    assert.isNull(await videos.getReadyVideoPathAsync("2026-03-03", null));

    const later = new Date(Date.now() + 60_000);
    fs.utimesSync(getCameraTimelapseDayDirectory(1, "2026-03-01"), later, later);
    assert.isNull(await videos.getReadyVideoPathAsync("2026-03-01", null));
  });

  it("encodes without B-frames, which would make a very short day impossible to join", async function () {
    addImage("2026-03-01", "a.jpg");

    await videos.encodeDayAsync("2026-03-01");

    assert.include(getFfmpegRuns()[0], "-bf 0 ");
  });

  for (const [width, height, frame] of [
    [1280, 720, "1280:720"],
    [4608, 2592, "1920:1080"],
    [2592, 4608, "608:1080"],
    [641, 481, "642:482"],
  ] as const) {
    it(`fits ${width}x${height} images into a ${frame} frame`, async function () {
      addImage("2026-03-01", "a.jpg", createJpeg(width, height));

      await videos.encodeDayAsync("2026-03-01");

      assert.include(getFfmpegRuns()[0], `pad=${frame}:`);
    });
  }

  it("keeps the first video's frame size until every video is gone", async function () {
    addImage("2026-03-01", "a.jpg", createJpeg(1280, 720));
    addImage("2026-03-02", "a.jpg", createJpeg(640, 480));
    await videos.encodeDayAsync("2026-03-01");
    await videos.encodeDayAsync("2026-03-02");
    assert.include(getFfmpegRuns()[1], "pad=1280:720:");

    fs.rmSync(getCameraTimelapseDayDirectory(1, "2026-03-01"), { recursive: true });
    fs.rmSync(getCameraTimelapseDayDirectory(1, "2026-03-02"), { recursive: true });
    await videos.removeOrphansAsync();
    addImage("2026-03-03", "a.jpg", createJpeg(640, 480));
    await videos.encodeDayAsync("2026-03-03");

    assert.include(getFfmpegRuns()[2], "pad=640:480:");
  });

  it("marks a video as pending again when its day gets another image", async function () {
    addVideoOf("2026-03-01", "one");
    assert.equal((await videos.getDaysAsync(null))[0]?.video, "ready");

    addImage("2026-03-01", "b.jpg");
    const later = new Date(Date.now() + 5000);
    fs.utimesSync(getCameraTimelapseDayDirectory(1, "2026-03-01"), later, later);

    assert.equal((await videos.getDaysAsync(null))[0]?.video, "pending");
  });

  it("reports the open day as recording, and leaves out days without images", async function () {
    addVideoOf("2026-03-01", "one");
    addImage("2026-03-02", "a.jpg");
    addImage("2026-03-03", "notes.txt");

    assert.deepEqual(await videos.getDaysAsync("2026-03-02"), [
      { day: "2026-03-01", video: "ready" },
      { day: "2026-03-02", video: "recording" },
    ]);
  });

  it("keeps the previous video and no partial file when encoding fails", async function () {
    addVideoOf("2026-03-01", "old");
    replaceFfmpeg('for last; do :; done; echo partial > "$last"; echo "bad frame" >&2; exit 1');

    await assertRejectsAsync(videos.encodeDayAsync("2026-03-01"), /code 1: bad frame/);

    assert.equal(fs.readFileSync(path.join(directory(), "2026-03-01.mp4"), "utf8"), "old");
    assert.isFalse(fs.existsSync(path.join(directory(), "encoding.tmp")));
  });

  it("fails without starting ffmpeg when no image can be read", async function () {
    addImage("2026-03-01", "a.jpg", Buffer.from("not a jpeg"));

    await assertRejectsAsync(videos.encodeDayAsync("2026-03-01"), /No readable images/);

    assert.isEmpty(getFfmpegRuns());
  });

  it("does not keep a video of a day that was removed while encoding", async function () {
    addImage("2026-03-01", "a.jpg");
    const day = getCameraTimelapseDayDirectory(1, "2026-03-01");
    replaceFfmpeg(`for last; do :; done; cat > "$last"; rm -r "${day}"`);

    await videos.encodeDayAsync("2026-03-01");

    assert.deepEqual(fs.readdirSync(directory()), ["frame-size.json"]);
  });

  it("stops ffmpeg when aborted", async function () {
    addImage("2026-03-01", "a.jpg");
    replaceFfmpeg("exec sleep 30");
    const abort = new AbortController();

    const encoding = videos.encodeDayAsync("2026-03-01", abort.signal);
    setTimeout(() => abort.abort(), 50);

    await assertRejectsAsync(encoding, /abort/i);
  });

  it("joins the ready videos in the range, oldest first, and leaves no files behind", async function () {
    addVideoOf("2026-03-01", "one,");
    addVideoOf("2026-03-02", "two,");
    addVideoOf("2026-03-03", "three,");
    addVideoOf("2026-03-04", "four,");
    addImage("2026-03-05", "a.jpg");

    const result = await videos.openAsync({ from: "2026-03-02" }, "2026-03-04");

    assert.equal(result.status, "ready");
    if (result.status === "ready") {
      assert.equal((await buffer(result.stream)).toString(), "two,three,");
      assert.equal(result.bytes, 10);
      assert.deepEqual([result.firstDay, result.lastDay], ["2026-03-02", "2026-03-03"]);
    }
    assert.isEmpty(fs.readdirSync(directory()).filter((file) => !file.endsWith(".mp4")));
    assert.isFalse(videos.isJoining);
  });

  it("reports an empty range, and allows one join at a time", async function () {
    addVideoOf("2026-03-01", "one");
    assert.deepEqual(await videos.openAsync({ to: "2026-02-28" }, null), { status: "empty" });

    const first = videos.openAsync({}, null);
    assert.deepEqual(await videos.openAsync({}, null), { status: "busy" });
    const result = await first;

    assert.equal(result.status, "ready");
    if (result.status === "ready") {
      result.stream.destroy();
    }
  });

  it("can join again after a join fails", async function () {
    addVideoOf("2026-03-01", "one");
    replaceFfmpeg("exit 1");

    await assertRejectsAsync(videos.openAsync({}, null), /code 1/);

    assert.isFalse(videos.isJoining);
    assert.deepEqual(fs.readdirSync(directory()), ["2026-03-01.mp4"]);
  });

  it("removes interrupted files and videos without images at startup", async function () {
    addVideoOf("2026-03-02", "two");
    for (const file of ["2026-03-01.mp4", "encoding.tmp", "joined.tmp", "join.txt"]) {
      fs.writeFileSync(path.join(directory(), file), "");
    }

    await videos.initializeAsync();

    assert.deepEqual(fs.readdirSync(directory()), ["2026-03-02.mp4"]);
  });
});
