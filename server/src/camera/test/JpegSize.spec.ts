import { assert } from "chai";
import { getJpegSize } from "../JpegSize";

/** 1280x720, with an APP0 segment and a Huffman table before the frame header. */
const JPEG_HEADER = "ffd8" + "ffe00004abcd" + "ffc40004abcd" + "ffc0000b0802d00500010111" + "00";

/** The header above, with an EXIF segment whose second entry is the orientation. */
function createRotatedHeader(orientation: number, isLittleEndian: boolean): Buffer {
  const exif = Buffer.alloc(44);
  const write16 = (value: number, at: number) =>
    isLittleEndian ? exif.writeUInt16LE(value, at) : exif.writeUInt16BE(value, at);
  const write32 = (value: number, at: number) =>
    isLittleEndian ? exif.writeUInt32LE(value, at) : exif.writeUInt32BE(value, at);
  exif.writeUInt16BE(0xffe1, 0);
  exif.writeUInt16BE(exif.length - 2, 2);
  exif.write(`Exif\0\0${isLittleEndian ? "II" : "MM"}`, 4, "latin1");
  write16(42, 12);
  write32(8, 14);
  write16(2, 18);
  write16(0x0100, 20);
  write16(0x0112, 32);
  write16(3, 34);
  write32(1, 36);
  write16(orientation, 40);
  const header = Buffer.from(JPEG_HEADER, "hex");
  return Buffer.concat([header.subarray(0, 2), exif, header.subarray(2)]);
}

describe("JpegSize.ts tests", function () {
  it("reads the size from the frame header", function () {
    assert.deepEqual(getJpegSize(Buffer.from(JPEG_HEADER, "hex")), { width: 1280, height: 720 });
  });

  it("skips fill bytes before a marker", function () {
    const jpeg = Buffer.from(JPEG_HEADER.replace("ffc0", "ffffffc0"), "hex");
    assert.deepEqual(getJpegSize(jpeg), { width: 1280, height: 720 });
  });

  for (const isLittleEndian of [true, false]) {
    it(`swaps the sides of an image turned a quarter, ${isLittleEndian ? "little" : "big"}-endian`, function () {
      for (const orientation of [1, 2, 3, 4, 0, 9]) {
        assert.deepEqual(getJpegSize(createRotatedHeader(orientation, isLittleEndian)), {
          width: 1280,
          height: 720,
        });
      }
      for (const orientation of [5, 6, 7, 8]) {
        assert.deepEqual(getJpegSize(createRotatedHeader(orientation, isLittleEndian)), {
          width: 720,
          height: 1280,
        });
      }
    });
  }

  it("ignores EXIF data that is damaged", function () {
    const jpeg = createRotatedHeader(6, true);
    jpeg.writeUInt32LE(0xffff, 2 + 14);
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
