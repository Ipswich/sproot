import { assert } from "chai";
import { getJpegSize } from "../JpegSize";

/** 1280x720, with an APP0 segment and a Huffman table before the frame header. */
const JPEG_HEADER = "ffd8" + "ffe00004abcd" + "ffc40004abcd" + "ffc0000b0802d00500010111" + "00";

describe("JpegSize.ts tests", function () {
  it("reads the size from the frame header", function () {
    assert.deepEqual(getJpegSize(Buffer.from(JPEG_HEADER, "hex")), { width: 1280, height: 720 });
  });

  it("skips fill bytes before a marker", function () {
    const jpeg = Buffer.from(JPEG_HEADER.replace("ffc0", "ffffffc0"), "hex");
    assert.deepEqual(getJpegSize(jpeg), { width: 1280, height: 720 });
  });

  for (const [description, hex] of [
    ["an empty file", ""],
    ["another format", "89504e470d0a1a0a0000000d"],
    ["a file cut off before the frame header", "ffd8ffe00004abcd"],
    ["image data without a frame header", "ffd8ffda0004abcd0000000000"],
    ["a size of zero", "ffd8ffc0000b080000000001011100"],
  ] as const) {
    it(`returns null for ${description}`, function () {
      assert.isNull(getJpegSize(Buffer.from(hex, "hex")));
    });
  }
});
