# Sproot

Sproot is a Raspberry Pi-based greenhouse controller and monitoring system with an eye towards extensibility and ease of maintenance. By utilizing 3D printed parts, easy to acquire electronics, and flexible software, Sproot aims to be a comprehensive approach to hands-off environmental regulation.
<div>
<img width="24%" alt="Sproot Sensor Data" src="docs/static/img/SensorData.png">
<img width="24%" alt="Sproot Output States" src="docs/static/img/OutputStates.png">
<img width="24%" alt="Sproot Automations" src="docs/static/img/Automations.png">
<img width="24%" alt="Sproot Sensor Configuration" src="docs/static/img/SensorSettings.png">
</div>


## Running for Production 
Grab the `docker-compose.yaml` file (or clone the repo), and run `sudo docker compose [--profile camera] up -d` . Images exist for `linux/amd64` and `linux/arm64`.

### Building locally
If you'd rather build the project yourself, clone the repo and edit the relevant lines in the `docker-compose.yaml` file and run `docker compose build [server | client]` from the root of the project.

## Running for Development

Some of the libraries this project builds against are Linux specific, so working inside of a container is generally recommended. There are two shortcuts for the pieces that don't need one.

### Everything in containers

From the project's root:

```
sudo docker compose -f docker-compose.yaml.development up -d
```

This will build and run the whole project, except with some extra packages preinstalled, and some tweaked development environment variables. You can then remote into (or attach your IDE to) the server's container (probably looks something like `sproot-server-1`). Once inside the container, navigate to `/sproot/server` and run `npm run start:dev` (or `npm run start` for no nodemon) to get things started.

If you only need the database, `up -d postgres pgadmin` brings up just those two services.

### The client, on the host

The client has no Linux specific dependencies, so it generally runs fine outside of a container. From the `client` directory, run `npm run start:dev`.

No setup is needed. The client calls the API on whatever address you opened the page from, and the Vite dev server forwards `/api` to the server at `localhost:3000`. That works from any browser that can reach the dev server, whatever its address.

If your api server is running on a different machine than the client, create `client/.env.development.local` and set `API_PROXY_TARGET` there (i.e, `http://192.168.1.1:3000`) rather than editing the template in place. It is gitignored, and unlike `.env.local` it takes precedence over `.env.development`.

### The server, on the host

From the `server` directory, `npm run start:dev` runs against a Postgres instance with no setup at all. The server loads `server/.env.development` automatically, and a local `server/.env` will override it if you create one.

Three things to have on the host:

* Node 26.15.0 (with npm 12), matching the container images - `.nvmrc` pins it, so `nvm use` picks it up
* A Postgres to connect to - the development compose file's database is the easiest way to get one: `sudo docker compose -f docker-compose.yaml.development up -d postgres pgadmin`
* `postgresql-client` - some database maintenance queries shell out to `psql`, and without it you'll see `Failed to delete old database ...: spawn psql ENOENT`

No hardware is required. The server boots and serves fine, and sensors that aren't present simply fail to read.

One caveat that applies inside the container as well: knex reads migrations from the compiled `dist` tree, so a newly added migration file won't be picked up by nodemon's automatic restart. Stop `start:dev` and run it again so that it rebuilds.

### The ESP32 firmware

The subcontroller firmware in `esp32/` is a [PlatformIO](https://platformio.org) project. It is not part of the npm workspaces, but the root `package.json` has shortcuts for it:

```
npm run test:esp32    # unit tests, run on your machine - no board needed
npm run build:esp32   # compile the firmware for the ESP32
```

Both need the `pio` command on your `PATH`:

* **In the development container** it is already installed. Run either command from `/sproot`.
* **If you use the PlatformIO extension for VS Code**, it has already installed PlatformIO for you in `~/.platformio/penv`. Add `~/.platformio/penv/bin` to your `PATH` (for example in `~/.bashrc`) to use the same install from a terminal.
* **Otherwise, on Linux**, install it with pipx: `sudo apt install pipx`, then `pipx install platformio` (and `pipx ensurepath` if `pio` isn't found afterwards).

The first build downloads the ESP32 toolchain (a few hundred MB) into `~/.platformio`. Tests download only a small native toolchain.

To flash a board over USB from Linux, install PlatformIO's udev rules and add yourself to the `dialout` group, then log out and back in:

```
curl -fsSL https://raw.githubusercontent.com/platformio/platformio-core/develop/platformio/assets/system/99-platformio-udev.rules | sudo tee /etc/udev/rules.d/99-platformio-udev.rules
sudo udevadm control --reload-rules && sudo udevadm trigger
sudo usermod -a -G dialout $USER
```

Then, from `esp32/`, `pio run -e esp32doit-devkit-v1 -t upload` builds and flashes the connected board, and `pio device monitor` shows its serial output.

#### Publishing a firmware release

The server hands out whatever firmware is committed in `server/static/firmware/esp32/`: the browser flasher (Settings -> Subcontrollers) writes all four `.bin` files to a fresh board, and devices already on the network update over the air when `manifest.json` lists a newer version than they run. To publish a new build:

1. Bump `VERSION` in `esp32/src/Version.h` (for example `v0.0.5` to `v0.0.6`). Devices only update to a higher version, so the script refuses to publish a version that is already there.
2. Run `npm run release:esp32` from the repository root. It builds the firmware, copies `firmware.bin`, `bootloader.bin`, `partitions.bin` and `boot_app0.bin` into `server/static/firmware/esp32/`, and rewrites `manifest.json` with the new version and the SHA-256 of `firmware.bin`, which devices check before installing.
3. Commit `esp32/src/Version.h` and `server/static/firmware/esp32/` together. Once a server running that commit is deployed, its subcontrollers page offers the update.

Usually only `firmware.bin` and `manifest.json` change. The other three files come from the pinned ESP32 platform and only change when it does.

#### Partition table

The firmware uses the framework's `min_spiffs.csv` partition table (`board_build.partitions` in `esp32/platformio.ini`): two 1.9 MB app slots for over-the-air updates and a small, unused SPIFFS partition. A device's partition table is only written when it is flashed over USB, through the browser flasher or `pio run -t upload`; over-the-air updates replace the app and leave the table alone.

Devices flashed before the firmware moved to `min_spiffs.csv` still have the default table, whose app slots are 1.25 MB (`0x140000` bytes), and cannot install a larger image over the air. Until every device has been re-flashed over USB once, `firmware.bin` has to stay within that limit: `npm run release:esp32` refuses to publish a larger image, and the firmware CI build fails on one. The browser flasher erases the whole device first, so a device re-flashed that way needs its Wi-Fi details entered again through its setup hotspot.

### Over SSH

When the client and server run on a remote machine, open `http://<host>:5173` directly. Only the Vite port needs to be reachable, since it forwards API calls to the server. If it isn't reachable, forward it over SSH and open `http://localhost:5173`:

```
ssh -L 5173:localhost:5173 <host>
```

## Parts
Foremost, I'd like to note that my implementation is soldered. This can still be implemented on a breadboard if that's more your speed, though it'll change what parts you truly need and make it "difficult" to attach it to the 3D printed mount.

The parts used in my implementation of Sproot are fairly common and easily acquired. I've ordered everything off of Amazon, but you could likely just as easily source things from Digikey, Mouser, or any other electronics supply store. Any links to parts are intended to be used as reference; however, for the most part, these are the parts I used (I tend to order plenty of replacements).

Lastly, this section is scoped for a basic "preconfigured" option, though you should be able to extrapolate from the [circuitry](/schematics//Sproot%20Circuit.pdf) fairly easily if you want to expand on what's here.
I'm no electrical engineer, so sort of a "take it as a starting point" plan.

#### Raspberry Pi
You need one. I've been using a Raspberry Pi 3B+, but there's no reason this couldn't be implemented on something more modern, or maybe even less modern (must be 64-bit though).

#### Circuitry and Hardware
* (1) [PCA9685 Board](https://www.amazon.com/dp/B08C9R9MZ2) - This is **NOT** the same as the bare  integrated circuit. I'm not an electrical engineer, so it's easier for me to get a part that has the necessary circuitry rather than constructing it myself. I've been using generic ones from Amazon. Ultimately, they all seem to be more or less modeled after the one designed by `Adafruit`.
* (4) [5v Relays](https://www.amazon.com/dp/B07WQH63FB) - This is **NOT** the same as the bare relay. There are loads of these on Amazon, and, if you want, you can get them as multi-channel boards. I've opted for single channel boards as I've historically had issues with a single relay dying on a board. Rather than having a 3-of-4 channel board, single channel boards are modular, and can be replaced easily.
* (4) [PC817 Opto-isolators](https://www.amazon.com/dp/B0CBKK6T3D)
* (1) [4.7k Ohm Resistor](https://www.amazon.com/dp/B07QJB3LGN)
* (1) [5x7cm Soldering Prototype Board](https://www.amazon.com/dp/B08WJCVJ1J)
* (4x 2 pin, 1x 3 pin, 1x 4pin) [Terminal Blocks](https://www.amazon.com/dp/B088LVP6ML)
* (10) [Female Header Pins](https://www.amazon.com/dp/B09MY5MJ36)
* (7) [Male Header Pins](https://www.amazon.com/dp/B06ZZN8L9S)
* (16) [Female Socket Type Header Pins](https://www.amazon.com/dp/B012ACSO4Y) - Optional, but enable you to swap out PC817 opto-isolators if one should fail.
* (1) [5v 4A Power Supply](https://www.amazon.com/dp/B087LY41PV)
* (1) [Female Barrel Jack Pigtail](https://www.amazon.com/dp/B07CWQPPTW) - Make sure to match the diameter and depth of the power supply plug.
* (1) USB Power Pigtail - Raspberry Pis 3B+ and older (and Raspberry Pi Zeros) use [Micro USB](https://www.amazon.com/dp/B09DKYPCXK); Raspberry Pis 4 and newer use [USB-C](https://www.amazon.com/dp/B0CMQ42P9Q).
* (8) [M2.5 x 10mm screws and nuts](https://www.amazon.com/dp/B09WJ4WF9K)
* (16) [M3 x 10mm screws and nuts](https://www.amazon.com/dp/B08YYZSZVP)
* (4x M2F, 11x F2F) [Jumper Wires](https://www.amazon.com/dp/B01EV70C78)
* (some) [PCB Wire](https://www.amazon.com/dp/B07TX6BX47) - Possibly optional, but highly recommended.

#### Outputs
* [TPLink Smart Strip](https://www.amazon.com/dp/B07G95FFN3)

#### Sensors
* [BME280](https://www.amazon.com/dp/B07KR24P6P)
* [DS18B20](https://www.amazon.com/dp/B08W27W7LJ)
* [ADS1115](https://www.amazon.com/dp/B0DP43DDZG)
* [Capacitive Moisture Sensors](www.amazon.com/dp/B094J8XD83)
