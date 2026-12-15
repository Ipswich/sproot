import { ESPLoader, FlashOptions, Transport } from "esptool-js";
import {
  getSubcontrollerBinaryAsync,
  getSubControllerBootloaderAsync,
  getSubControllerPartitionsAsync,
  getSubControllerApplicationAsync,
} from "@sproot/sproot-client/src/requests/requests_v2";
import { WebSerialPort } from "./SerialLink";

const FLASH_BAUD_RATE = 460800;

export interface FlashFirmwareOptions {
  /** Erases the whole flash, including the device's saved Wi-Fi credentials, key and hotspot password. */
  eraseAll: boolean;
  onProgress: (percent: number) => void;
  onLog: (line: string) => void;
}

/**
 * Writes the bootloader, partition table, `boot_app0` and the application to the device, then resets it into the
 * new firmware. The port is closed when this returns.
 */
export async function flashFirmwareAsync(
  port: WebSerialPort,
  options: FlashFirmwareOptions,
): Promise<void> {
  options.onLog("Downloading the firmware from Sproot...");
  const [bootloader, partitions, bootApp0, application] = await Promise.all([
    getSubControllerBootloaderAsync("esp32"),
    getSubControllerPartitionsAsync("esp32"),
    getSubControllerApplicationAsync("esp32"),
    getSubcontrollerBinaryAsync("esp32"),
  ]);

  const transport = new Transport(
    port as unknown as ConstructorParameters<typeof Transport>[0],
    false,
    true,
  );
  const loader = new ESPLoader({
    transport,
    baudrate: FLASH_BAUD_RATE,
    terminal: {
      clean: () => {},
      writeLine: (line: string) => options.onLog(line),
      write: () => {},
    },
  });

  const flashOptions: FlashOptions = {
    fileArray: [
      { address: 0x1000, data: bootloader },
      { address: 0x8000, data: partitions },
      { address: 0xe000, data: bootApp0 },
      { address: 0x10000, data: application },
    ],
    flashFreq: "40m",
    flashMode: "dio",
    flashSize: "4MB",
    compress: true,
    eraseAll: options.eraseAll,
    reportProgress(fileIndex: number, written: number, total: number) {
      const fileShare = 100 / flashOptions.fileArray.length;
      const fileProgress = total ? written / total : 0;
      options.onProgress(
        Math.round(fileIndex * fileShare + fileProgress * fileShare),
      );
    },
  };

  try {
    await loader.main();
    await loader.writeFlash(flashOptions);
    await loader.after();
    options.onProgress(100);
  } finally {
    try {
      await transport.disconnect();
    } catch {
      // The port never opened, or the device was unplugged.
    }
  }
}
