#!/usr/bin/env node
/**
 * Builds the ESP32 firmware and publishes it to server/static/firmware/esp32/, where the server
 * serves it to the browser flasher and to devices updating over the air.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ENVIRONMENT = "esp32doit-devkit-v1";

/**
 * App slot size in the default partition table that devices flashed before the switch to min_spiffs.csv still use.
 * A partition table only changes over USB, so those devices reject a larger image over the air.
 */
const LEGACY_APP_SLOT_BYTES = 0x140000;

const esp32Dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(esp32Dir, "..");
const buildDir = path.join(esp32Dir, ".pio", "build", ENVIRONMENT);
const releaseDir = path.join(repoRoot, "server", "static", "firmware", "esp32");
const manifestPath = path.join(releaseDir, "manifest.json");
const versionHeaderPath = path.join(esp32Dir, "src", "Version.h");

function fail(message) {
  console.error(`\nrelease:esp32: ${message}`);
  process.exit(1);
}

function run(args, options = {}) {
  const result = spawnSync("pio", args, { cwd: esp32Dir, encoding: "utf8", ...options });
  if (result.error) {
    fail(`could not run pio (${result.error.message}). See the README's "The ESP32 firmware" section.`);
  }
  if (result.status !== 0) {
    fail(`pio ${args.join(" ")} exited with status ${result.status}.`);
  }
  return result.stdout;
}

function parseVersion(text) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(text);
  return match ? match.slice(1).map(Number) : null;
}

function isNewer(candidate, current) {
  for (let i = 0; i < 3; i++) {
    if (candidate[i] !== current[i]) {
      return candidate[i] > current[i];
    }
  }
  return false;
}

function sha256(filePath) {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

const versionMatch = /VERSION\[\]\s*=\s*"([^"]+)"/.exec(readFileSync(versionHeaderPath, "utf8"));
const version = versionMatch?.[1];
if (!version || !parseVersion(version)) {
  fail(`could not read a vMAJOR.MINOR.PATCH version from ${path.relative(repoRoot, versionHeaderPath)}.`);
}

const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const publishedVersion = parseVersion(manifest.version);
if (publishedVersion && !isNewer(parseVersion(version), publishedVersion)) {
  fail(
    `src/Version.h says ${version}, but ${manifest.version} is already published. ` +
      "Devices only update to a higher version, so bump VERSION in esp32/src/Version.h first.",
  );
}

console.log(`Building firmware ${version} (${ENVIRONMENT})...`);
run(["run", "-e", ENVIRONMENT], { stdio: "inherit" });

const coreDir = JSON.parse(run(["system", "info", "--json-output"])).core_dir.value;
const files = {
  "bootloader.bin": path.join(buildDir, "bootloader.bin"),
  "partitions.bin": path.join(buildDir, "partitions.bin"),
  "boot_app0.bin": path.join(coreDir, "packages", "framework-arduinoespressif32", "tools", "partitions", "boot_app0.bin"),
  "firmware.bin": path.join(buildDir, "firmware.bin"),
};

for (const [name, source] of Object.entries(files)) {
  if (!existsSync(source)) {
    fail(`expected ${name} at ${source}, but it is not there.`);
  }
}

const firmwareBytes = statSync(files["firmware.bin"]).size;
if (firmwareBytes > LEGACY_APP_SLOT_BYTES) {
  fail(
    `firmware.bin is ${firmwareBytes} bytes, larger than the ${LEGACY_APP_SLOT_BYTES}-byte app slot of devices still on ` +
      "the old partition table, which could not install it over the air. See the README's \"Partition table\" section.",
  );
}
console.log(`\nfirmware.bin is ${firmwareBytes} bytes (${Math.round((100 * firmwareBytes) / LEGACY_APP_SLOT_BYTES)}% of the old app slot)`);

console.log(`\nPublishing to ${path.relative(repoRoot, releaseDir)}/`);
for (const [name, source] of Object.entries(files)) {
  const destination = path.join(releaseDir, name);
  const before = existsSync(destination) ? sha256(destination) : null;
  copyFileSync(source, destination);
  const after = sha256(destination);
  console.log(`  ${name.padEnd(15)} ${after === before ? "unchanged" : "updated"}`);
}

const newManifest = { version, path: manifest.path, sha256: sha256(path.join(releaseDir, "firmware.bin")) };
writeFileSync(manifestPath, JSON.stringify(newManifest, null, 2) + "\n");
console.log(`  manifest.json   ${manifest.version} -> ${version}, sha256 ${newManifest.sha256}`);

console.log("\nCommit esp32/src/Version.h and server/static/firmware/esp32/ together.");
