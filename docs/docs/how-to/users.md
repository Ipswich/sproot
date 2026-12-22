---
sidebar_position: 13
title: Users and login
---

# Users and login

Sproot can ask people to log in, and limit what each of them can do. This is off by default: until you turn it on, anyone who can reach Sproot on your network has full access.

## Turning it on

1. In `docker-compose.yaml`, set `x-default-user-name` and `x-default-user-password` to the username and password you want.
2. Change `AUTHENTICATION_ENABLED` to `"true"`.
3. Run `docker compose up -d`.

Sproot creates that user as an admin the first time it starts with authentication on. Once a user exists the default values are ignored, so changing them later has no effect.

`AUTHENTICATION_ENABLED` has to be `"true"` or `"false"`. Sproot doesn't start with any other value, so that a typo can't leave it open to everyone.

Users can't be added, changed or even listed while authentication is off. Otherwise, anyone on your network could add an admin for later.

A login lasts 3 days. Using Sproot during the second half of that time starts the 3 days over, so you stay logged in on a device if you open Sproot there every day. If you don't, you're logged out between a day and a half and 3 days after you last used it. To change how long a login lasts, set `SESSION_DURATION_MS` to a number of milliseconds.

## Logging in

While there is only one user, the login page just asks for the password. Once you add a second user, it asks for a username too.

After 10 failed attempts within 5 minutes, you have to wait a few minutes before trying again from the same address. Attempts for every user count together.

Sproot's log says who logged in, and which address each failed attempt came from. It also records who added, changed or deleted a user. If you use [Grafana](/how-to/observability), it can alert you when many logins fail.

Your account button is at the bottom of the menu, next to the light and dark mode switch. Use it to change your password or log out. Changing your password logs you out everywhere else.

### HTTPS

If you open Sproot over plain HTTP, the login page suggests using HTTPS, because over HTTP your password crosses the network unencrypted. Sproot serves HTTPS on the same address. It creates its own certificate, so your browser warns you about it the first time.

HTTP and HTTPS have separate logins, so you have to log in again after switching.

## Users and roles

Admins manage users under **Settings → Users**. Each user has one of three roles:

| Role         | Can do                                                                                                                              |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| **Viewer**   | See live view, sensor data, outputs, automations, journals and most settings                                                        |
| **Operator** | Also control outputs, and edit automations and journals                                                                             |
| **Admin**    | Everything, including sensors, outputs, subcontrollers, cameras, notifications, backups, logs, restarting Sproot and managing users |

Changing a user's role takes effect right away. Setting a new password for someone, or deleting them, logs them out everywhere. There always has to be at least one admin, so the last one can't be deleted or given another role.

## If you forget your password

Another admin can set a new password for you under **Settings → Users**. If there isn't one, reset the default user from the computer Sproot runs on:

1. In `docker-compose.yaml`, set `x-default-user-name` to your username and `x-default-user-password` to a new password.
2. Run `docker compose up -d`.
3. Run `docker compose exec server node dist/resetAdmin.js`.

That user can now log in as an admin with the new password, and is logged out everywhere else. If no user has that name, a new admin is created. Other users don't change.

## Restoring a backup

A backup contains the users and passwords from when it was made, and restoring it replaces the current ones. See [Restoring from a backup](/how-to/backups#restoring-from-a-backup).

## Scripts

Scripts can log in as well. Send a username and password to `/api/v2/authenticate/token`, and use the token it returns as a bearer token. A token lasts for the session duration and then expires, however much it is used. The API is documented at `/api/v2/docs` on your Sproot.

Use the same address you open Sproot at in your browser, on port 80 (HTTP) or 443 (HTTPS). The server's own port, 3000, only accepts connections from the computer Sproot runs on.
