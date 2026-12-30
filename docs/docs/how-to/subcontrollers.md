---
sidebar_position: 7
title: Subcontrollers
---

# Subcontrollers

While Sproot is easy to deploy on a Raspberry Pi, that means that it generally needs to be located in the same place as the things that it's regulating. Sometimes this is fine: as the host, it'll run in the background even if it loses Wi-Fi for whatever reason. However, it also means that if you've got a shelf on one side of the room and a second shelf across the room, you can't easily connect them to sproot.

Enter subcontrollers. ESP32s are nifty little devices, perfectly suited for this. They can be easily flashed and added to Sproot, enabling control of devices anywhere within reach of the Wi-Fi network and a power source.

## Setting Up a Subcontroller

<p style={{ textAlign: 'center' }}>
  <img src="/docs/img/Subcontrollers.png" alt="Subcontrollers" style={{ width: '30%', maxWidth: '100%', height: 'auto' }} />
</p>

Sproot sets up an ESP32 over a USB cable. Over the cable it flashes the firmware, gives the device a key, and sends it Wi-Fi credentials when it needs them. From then on, Sproot and the device talk over an encrypted connection that only that key opens, so nothing else on your network can read or control the device.

You'll need:

- An ESP32 development board with the original ESP32 chip, and a USB cable that carries data (some cables only charge).
- A computer with Chrome or Edge. Setup uses Web Serial, which other browsers don't support. Open Sproot over HTTPS or on `localhost`; browsers turn Web Serial off on other plain HTTP pages.
- For a new device, the name and password of the Wi-Fi network Sproot is on. ESP32s only join 2.4 GHz networks.

To set up a device:

1. Plug the ESP32 into your computer and go to `Settings -> Subcontrollers`.
2. Click `Set up ESP32`.
3. Click `Select device` and pick the ESP32 in the list your browser shows. Sproot reads the board's host name, firmware version and saved Wi-Fi network without changing anything, which can take up to a minute. If the board has no saved Wi-Fi network, Sproot selects `Enter new Wi-Fi credentials` for you. If its firmware doesn't match, or the board doesn't answer because it's new or runs older firmware, Sproot ticks `Flash firmware` and keeps it ticked, since setup needs this Sproot's firmware. If the board already runs the firmware this Sproot serves, `Flash firmware` is unticked and disabled, unless you tick `Factory reset (erase everything)`. `Flash` and `Erase Wi-Fi and key` stay disabled until you select a device, and then use the same port.
4. Choose the Wi-Fi credentials. `Keep the device's saved Wi-Fi credentials` is the default: a device that has joined Wi-Fi before keeps its network, and Sproot asks for one only if the device has none saved. Choose `Enter new Wi-Fi credentials` to move the device to another network; leave the password empty for an open network. You can also give a new device a name; otherwise it's named after its host name.
5. Leave `Flash firmware` ticked for a new board, or one that needs new firmware. Tick `Factory reset (erase everything)` to start from a blank board; it always flashes the firmware. Flashing without a factory reset keeps the device's saved settings, including its Wi-Fi credentials. If the device already runs Sproot's current firmware, `Flash firmware` is unticked and the button reads `Configure`: use it to change the device's settings, for example to move it to another Wi-Fi network.
6. Click `Flash`, or `Configure` if you aren't flashing.

Sproot then works through these steps, and shows the device's log as it goes:

- **Flash the firmware.** This keeps the device's saved settings, unless `Factory reset (erase everything)` is ticked; that also erases the saved Wi-Fi credentials, so Sproot asks for new ones.
- **Identify the device.** Sproot asks the device for its host name, firmware version and saved Wi-Fi network. A device with saved Wi-Fi credentials can take up to a minute to answer. If you chose to keep the saved Wi-Fi credentials and the device has none, Sproot asks for them here.
- **Adopt it in Sproot.** Sproot adds the device to its list, or finds it there if it's set up again, and makes a new key and hotspot password for it.
- **Send the key and Wi-Fi credentials.** The device saves the key, and any new Wi-Fi credentials, and restarts.
- **Wait for the device to connect.** Sproot finds the device on your network and opens the encrypted connection. This usually takes under a minute.

When it finishes, Sproot shows the device's hotspot password (see [the hotspot](#the-setup-hotspot)). You can unplug the device and power it wherever it will live.

Setting up a device again gives it a new key. The old key keeps working until the device connects with the new one, so if you stop part way through, the device stays connected as before.

At this point, you should have a new Subcontroller ready to have sensors and outputs added to it. Those steps are virtually identical to connecting them to the Raspberry Pi. You can find steps for sensors [here](sensors/#integrating-devices) and for outputs [here](outputs/#integrating-devices).

### If Setup Stops

Sproot says which step stopped and what to try. The common causes:

- **"This browser can't use USB devices":** use Chrome or Edge on a computer, and open Sproot over HTTPS or on `localhost`.
- **The port could not be opened:** another program or browser tab is using the board. Close serial monitors and other Sproot tabs, then try again.
- **Flashing failed:** check that you picked the ESP32 in the port list. Some boards need you to hold their `BOOT` button while flashing starts.
- **Nothing came from the board:** you may have picked the wrong port, or the board has no firmware yet. Tick `Flash firmware`.
- **The board is running but never answered:** it has older firmware. Tick `Flash firmware`.
- **The device refused the settings:** check the Wi-Fi network name and password. Passwords are 8 to 63 characters.
- **The device did not connect:** check the device log in the setup window. If it couldn't join Wi-Fi, set it up again without flashing and choose `Enter new Wi-Fi credentials`. Sproot keeps trying in the background, so it may still connect.

### Erasing a Device's Wi-Fi and Key

`Erase Wi-Fi and key`, at the bottom of the setup window, needs a selected device that answered and has a saved Wi-Fi network. It asks you to click it again to confirm, then clears the device's Wi-Fi credentials, key and hotspot password over USB. The device restarts into an open setup hotspot, and Sproot can no longer connect to it until it's set up again. The firmware stays on the device. To remove it from Sproot as well, delete it from the subcontroller list.

## Upgrading From Earlier Versions

This version of Sproot talks to ESP32s over an encrypted connection, which older firmware doesn't support. Each ESP32 you set up with an earlier version of Sproot needs new firmware over USB, once:

1. Unplug the device from where it's installed and plug it into your computer.
2. In `Settings -> Subcontrollers`, the device shows as `Not adopted`, because Sproot has no key for it yet. Open it and click `Set up over USB`.
3. Leave `Keep the device's saved Wi-Fi credentials` and `Flash firmware` selected, and follow the steps above. The device keeps the Wi-Fi network it was already on.

The device keeps its place in Sproot, along with its sensors and outputs, because Sproot recognizes it by its host name.

## Connection Status

Each device in `Settings -> Subcontrollers` shows the state of its connection. Open a device to see more detail, including when it entered that state.

| Status           | What it means                                                                                                                | What to do                                                                                                                  |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Connected        | Sproot has an encrypted connection to the device.                                                                            | Nothing.                                                                                                                    |
| Connecting       | Sproot is opening the connection, or reconnecting after it dropped.                                                          | Wait a moment.                                                                                                              |
| Unreachable      | Sproot can't find or reach the device on the network.                                                                        | Check that it has power and is in range of Wi-Fi. If it can't join Wi-Fi, it opens its [setup hotspot](#the-setup-hotspot). |
| Handshake failed | The device refused Sproot's key. It may have been reset, or set up by another Sproot.                                        | Set it up again over USB.                                                                                                   |
| Old firmware     | The device runs firmware from before encrypted connections.                                                                  | [Reflash it over USB](#upgrading-from-earlier-versions).                                                                    |
| Not adopted      | Sproot has no key for this device, for example one added before this version of Sproot, or because `ENCRYPTION_KEY` changed. | [Set it up over USB](#upgrading-from-earlier-versions).                                                                     |

For `Not adopted`, `Old firmware` and `Handshake failed`, open the device and click its setup button. Setting up a `Not adopted` or `Old firmware` device starts with `Flash firmware` ticked.

## The Setup Hotspot

When a device can't join its Wi-Fi network, it opens its own Wi-Fi network, named something like `Sproot-esp32-6C6F`, so you can give it new Wi-Fi credentials from your phone. Connect to it, and a page opens where you enter the details; the device then tries to join that network.

The hotspot is protected with WPA2 and a password unique to each device, which Sproot creates during setup. Sproot shows it when setup finishes, and you can see it again any time: open the device in `Settings -> Subcontrollers` and click the eye icon next to `Hotspot password`. If setup stops before the device accepts its new settings, Sproot keeps showing the password the device still uses. A device that was reset, or never set up, opens its hotspot without a password.

## Firmware Updates

An orange icon beside a connected device means a firmware update is available.

Open a device in `Settings -> Subcontrollers` to see its firmware version and the version this Sproot ships. When Sproot ships a newer version, click `Update over the network`. The device must be `Connected`.

Sproot sends the new firmware to the device over its encrypted connection and shows the progress in the panel. Only your Sproot can send it, since the connection uses the device's key. The device checks the firmware against the size and checksum Sproot sent first, and installs it only if both match, so a corrupted or altered image is refused. Once the firmware is installed, the device restarts and reconnects, which takes about a minute, and the panel shows the new version.

If an update fails, the panel says why, and the device keeps running its current firmware. You can try again, or plug the device into your computer and click `Flash over USB`, which always works, including for a device that can't connect.
