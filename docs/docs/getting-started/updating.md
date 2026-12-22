---
sidebar_position: 3
title: Updating
---

# Updating

These steps update a Sproot that runs from the published images. Your settings and data stay in place.

1. [Create a backup](/how-to/backups#creating-a-backup) and download it.
2. Get the new `docker-compose.yaml` file from the [repo](https://github.com/Ipswich/sproot). New versions can add services and settings to it, so don't skip this. Keep your old file until you're done.
3. Copy your own values from the old file to the new one: the passwords and keys at the top, `TZ`, and anything else you changed, such as `AUTHENTICATION_ENABLED`. If you have a `.env` or `docker-compose.override.yaml` file, leave it where it is.

   Make sure `x-encryption-key` keeps its old value, because Sproot can't read the notification addresses and subcontroller keys it has stored without it. Older files call it `x-jwt-secret`: copy that value to `x-encryption-key`.

4. From the folder with your `docker-compose.yaml`, download the new images and start them:

   ```bash
   docker compose pull
   docker compose up -d
   ```

   If you use the built-in camera, add `--profile camera` to both commands, as in `docker compose --profile camera pull`.

Sproot updates its database when it starts, so the first start can take longer than usual.

If you [build from source](/getting-started/installation#build-from-source), run `git pull` and `docker compose build` instead of `docker compose pull`.

## After updating

- If you use ESP32s, check `Settings -> Subcontrollers` for new firmware. See [Firmware updates](/how-to/subcontrollers#firmware-updates), or [Upgrading from earlier versions](/how-to/subcontrollers#upgrading-from-earlier-versions) if a device shows as `Not adopted`.
- If your old `docker-compose.yaml` started pgAdmin along with Sproot, [remove the old pgAdmin](/how-to/database-access#updating-from-an-older-version).
