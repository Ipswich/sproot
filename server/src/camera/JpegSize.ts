export type ImageSize = { width: number; height: number };

const START_OF_IMAGE = 0xffd8;
const START_OF_SCAN = 0xda;
const EXIF_SEGMENT = 0xe1;
const EXIF_HEADER = "Exif\0\0";
const ORIENTATION_TAG = 0x0112;
/** The lowest EXIF orientation that turns the image a quarter. All higher ones do too. */
const FIRST_QUARTER_TURN = 5;
/** Markers in the start-of-frame range that do not start a frame: DHT, JPG and DAC. */
const NOT_START_OF_FRAME = [0xc4, 0xc8, 0xcc];

/**
 * Reads the size a JPEG is shown at, after the rotation in its EXIF data, or returns null when it has
 * no frame header.
 */
export function getJpegSize(jpeg: Buffer): ImageSize | null {
  if (jpeg.length < 2 || jpeg.readUInt16BE(0) !== START_OF_IMAGE) {
    return null;
  }

  let isTurned = false;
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
      if (width === 0 || height === 0) {
        return null;
      }
      return isTurned ? { width: height, height: width } : { width, height };
    }
    const end = offset + 2 + jpeg.readUInt16BE(offset + 2);
    if (marker === EXIF_SEGMENT) {
      isTurned ||= getOrientation(jpeg.subarray(offset + 4, end)) >= FIRST_QUARTER_TURN;
    }
    offset = end;
  }
  return null;
}

/** Reads the orientation, 1 to 8, from an EXIF segment. Returns 1, upright, when it has none. */
function getOrientation(segment: Buffer): number {
  if (segment.toString("latin1", 0, EXIF_HEADER.length) !== EXIF_HEADER) {
    return 1;
  }

  const tiff = segment.subarray(EXIF_HEADER.length);
  const isLittleEndian = tiff.toString("latin1", 0, 2) === "II";
  const readUInt16 = (at: number) =>
    isLittleEndian ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at);
  try {
    const directory = isLittleEndian ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
    const entryCount = readUInt16(directory);
    for (let index = 0; index < entryCount; index++) {
      const entry = directory + 2 + index * 12;
      if (readUInt16(entry) === ORIENTATION_TAG) {
        const orientation = readUInt16(entry + 8);
        return orientation <= 8 ? orientation : 1;
      }
    }
  } catch {
    // Reading past the end of a damaged segment throws.
  }
  return 1;
}
