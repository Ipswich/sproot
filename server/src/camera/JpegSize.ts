export type ImageSize = { width: number; height: number };

const START_OF_IMAGE = 0xffd8;
const START_OF_SCAN = 0xda;
/** Markers in the start-of-frame range that do not start a frame: DHT, JPG and DAC. */
const NOT_START_OF_FRAME = [0xc4, 0xc8, 0xcc];

/** Reads the size from a JPEG's frame header, or returns null when it has none. */
export function getJpegSize(jpeg: Buffer): ImageSize | null {
  if (jpeg.length < 2 || jpeg.readUInt16BE(0) !== START_OF_IMAGE) {
    return null;
  }

  let offset = 2;
  while (offset + 9 <= jpeg.length && jpeg[offset] === 0xff) {
    const marker = jpeg[offset + 1]!;
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    if (marker === START_OF_SCAN) {
      return null;
    }
    if (marker >= 0xc0 && marker <= 0xcf && !NOT_START_OF_FRAME.includes(marker)) {
      const height = jpeg.readUInt16BE(offset + 5);
      const width = jpeg.readUInt16BE(offset + 7);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    offset += 2 + jpeg.readUInt16BE(offset + 2);
  }
  return null;
}
