---
sidebar_position: 12
title: Observability (optional)
---

# Observability (optional)

Sproot can send detailed telemetry to an [OpenTelemetry](https://opentelemetry.io/) backend that you run, such as Grafana. Use it to see how Sproot is doing over time, and to find out why something went wrong. It is off by default, and Sproot works the same without it.

When it is on, Sproot sends:

- **Metrics**: API request rates and errors, login attempts, sensor reads, output changes, ESP32 connections, requests and firmware versions, automation and scheduled job timings, backups, database and memory use, the CPU and memory used by the programs the server runs, Postgres's connections, reads and writes, table sizes, CPU and memory, and the camera's frame rate, capture times, restarts, CPU and memory.
- **Traces**: what happened during each API request, page load, automation run, timelapse capture and timelapse video, from your browser through the gateway and server to the database and camera, and errors in the browser.
- **Logs**: the server's and camera's logs, linked to the trace of the request that wrote them.
- **Profiles** (optional): where the server spends its CPU time and memory.

Everything is sent to the address you configure, and nowhere else.

## Run a backend

The simplest backend is Grafana's [`grafana/otel-lgtm`](https://github.com/grafana/docker-otel-lgtm) image, which bundles Grafana with storage for every kind of telemetry Sproot sends. It is meant for trying things out and for small setups like a home greenhouse. Run it on another computer on your network, not on the Raspberry Pi, because it needs more memory than the Pi has to spare.

Sproot's dashboards and alert rules are in the [`observability/grafana`](https://github.com/Ipswich/sproot/tree/main/observability/grafana) folder of the repo. From a copy of the repo, this command starts the backend with them loaded:

```bash
docker run -d --name lgtm --restart unless-stopped \
  -p 3000:3000 -p 4317:4317 -p 4318:4318 -p 4040:4040 \
  -v "$PWD/observability/grafana/dashboards:/etc/grafana/dashboards/sproot:ro" \
  -v "$PWD/observability/grafana/provisioning/dashboards/sproot.yaml:/otel-lgtm/grafana/conf/provisioning/dashboards/sproot.yaml:ro" \
  -v "$PWD/observability/grafana/provisioning/alerting/sproot.yaml:/otel-lgtm/grafana/conf/provisioning/alerting/sproot.yaml:ro" \
  grafana/otel-lgtm
```

Grafana is then at `http://<backend-address>:3000`. The image keeps its data inside the container, so removing the container deletes it; see the image's documentation for keeping data and for logging in.

## Turn it on in Sproot

In the folder with your `docker-compose.yaml`, create or edit a file named `.env` and set the backend's address:

```bash
OTEL_EXPORTER_OTLP_ENDPOINT=http://<backend-address>:4318
# Optional: send profiles too.
PYROSCOPE_SERVER_ADDRESS=http://<backend-address>:4040
```

Then restart Sproot with `docker compose up -d`. Telemetry starts arriving within a minute.

The browser's traces are sent to Sproot itself, which passes them to the backend, so the backend does not need to be reachable from the devices you browse Sproot on.

### Ports

| Port on the backend | Used by                                                         |
| ------------------- | --------------------------------------------------------------- |
| 4318                | The server, the camera and the browser (OTLP over HTTP)         |
| 4317                | The gateway (OTLP over gRPC)                                    |
| 4040                | Profiles (Pyroscope), only if `PYROSCOPE_SERVER_ADDRESS` is set |

### Settings

| Variable                       | What it does                                                                                          |
| ------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `OTEL_EXPORTER_OTLP_ENDPOINT`  | The backend's OTLP/HTTP address. Telemetry is off when it is empty.                                   |
| `PYROSCOPE_SERVER_ADDRESS`     | The Pyroscope address for profiles. Profiling is off when it is empty.                                |
| `NGINX_OTEL_EXPORTER_ENDPOINT` | The gateway's gRPC address, if it is not port 4317 on the same host as `OTEL_EXPORTER_OTLP_ENDPOINT`. |
| `OTEL_SDK_DISABLED`            | Set to `true` to turn telemetry off without removing the address.                                     |

Other standard [OpenTelemetry settings](https://opentelemetry.io/docs/specs/otel/configuration/sdk-environment-variables/) also work when added to a service's `environment` in `docker-compose.yaml`, such as `OTEL_METRIC_EXPORT_INTERVAL` (in milliseconds) to send metrics more often than once a minute. If you change the server's `OTEL_SERVICE_NAME`, pick the new name from the dashboard's Service menu, and change `sproot-server` in the alert rules to match.

## The dashboards

The Sproot folder has an overview, and a dashboard for each part of Sproot that reports on itself.

### Sproot overview

The **Sproot overview** dashboard shows whether the server, the camera and Postgres are reporting, and compares the CPU and memory each one uses. Links at the top open the other dashboards. It reads the services named `sproot-server` and `sproot-camera`.

### Sproot server

The **Sproot server** dashboard starts with a row of headline numbers: whether the server is reporting, the API's request rate, errors and response time, sensor read failures, disconnected ESP32s, how busy the server is and how much disk is free. Below that are sections for the API, sensors and outputs, automations and scheduled jobs, the database and storage, and the server's runtime.

The **Login attempts** and **Account activity** panels, in the API section, show how often people log in or fail to, and from which address. They are empty while [authentication](/how-to/users) is off.

The ESP32 panels in the sensors and outputs section show each subcontroller's connection state, how long requests to it take, the requests that failed and why, and how often its host name failed to resolve over mDNS. The **ESP32 firmware versions** table lists the firmware each subcontroller reported when it last connected, so you can see which ones still need an update.

Sensors, outputs, ESP32s and automations are listed by name, with their ID after it. If you rename one, the dashboard shows each name for the time it was in use. Data from before Sproot sent names shows only the ID.

The **Automations met** panel shows when each automation's conditions were met. It is updated once a minute, so it can miss an automation that is met only briefly; **Automation triggers** counts every time an automation's conditions became met.

To dig into a slow request or a failure, open **Explore** in Grafana, choose the Tempo data source and search for the `sproot-server` or `sproot-client` service. Errors in the browser appear there too, as `browser.exception` spans from `sproot-client`. The server's and camera's logs are in the Loki data source, under `sproot-server` and `sproot-camera`. The gateway sends traces but not logs; its access log is in its container's output, which `docker compose logs gateway` shows.

The **Backup size**, **Backup generation time** and **Time since last backup** panels, in the same section as the database, cover both nightly backups and ones you create yourself.

The **Timelapse images** and **Timelapse image size** panels, in the same section, show how many timelapse images Sproot keeps and how much space they use, across all of your cameras. Timelapse videos aren't included.

The **Child processes** section covers the separate programs the server runs, which **Sproot CPU** and **Sproot memory** leave out: `ffmpeg` for timelapse videos, `tar` for timelapse downloads, and `pg_dump`, `pg_restore` and `psql` for backups and restores. It shows how much CPU and memory each uses, how long it runs, and whether it succeeded. The work PostgreSQL does during a backup is in the database's container, so it is not included.

The **Notification deliveries** and **Heartbeat pings** panels, in the automations and scheduled jobs section, show whether notifications reached their destinations and whether Sproot's outside watchdog is being pinged.

The server's warnings and errors are listed at the bottom.

The **Recent startups** table, in the database and storage section, lists each time the server started and how long it took to start serving. Open one to see how long each step took, such as the database migrations, loading the sensors and outputs, or connecting to the camera.

### Sproot camera

The **Sproot camera** dashboard is the camera service's own view of itself: whether the camera is healthy, how many frames it produces compared with the rate it is set to, how long still images take, how often it stopped responding and was restarted, and how much CPU and memory it uses. Its warnings and errors are listed at the bottom.

If several cameras report to the same backend, each one gets its own row of headline numbers and its own lines in the panels below. Pick one or more from the **Camera** menu at the top to only see those. Cameras are named after their device's host name and port, such as `greenhouse-pi:3002`. To choose a name yourself, add `OTEL_RESOURCE_ATTRIBUTES: "service.instance.id=Greenhouse"` to the camera's `environment` in `docker-compose.yaml`, with a different name for each camera.

The camera produces livestream frames whether or not anyone is watching. The Sproot server reads the livestream over one connection and passes it on to everyone watching, so **Stream connections** is normally 0 or 1; **Open streams** on the server's dashboard counts the viewers.

### Sproot postgres

The **Sproot postgres** dashboard is the database's own view of itself, in two sections:

- **Postgres instance** covers everything that uses the same Postgres: CPU, memory, connections, data read and written, and lock waits.
- **Sproot's database** covers only Sproot: transactions, rows changed, how often the cache has the data it needs, the size of each history table, and whether the background jobs run.

Postgres cannot send metrics itself, so the Sproot server asks it for these values once a minute. When the Sproot server stops, this dashboard stops too. When Postgres stops answering, **Reporting** turns red and the other panels keep their last values.

If you run your own Postgres instead of the one that comes with Sproot, some panels need more from it, and stay empty or incomplete without it:

- **Connections**, **Lock waits** and **Longest transaction** include other users' connections only when Sproot's database user is a superuser or has the `pg_monitor` role.
- **Data written** and **Data read** need Postgres 16 or newer.
- **Memory** needs Postgres to run on Linux, and Sproot's database user to be a superuser or have both the `pg_read_server_files` role and permission to run `pg_read_file`.
- **CPU** needs the same as **Memory**, and Postgres to run in a container.

### Sproot client

The **Sproot client** dashboard shows how Sproot performs in the browsers people use it from: how quickly pages appear and respond, how long API requests take with the network included, and errors in the browser. The tables of failed requests, slow requests and errors link to their traces, so you can follow a request from the browser to the database.

It is drawn from traces instead of metrics, so it works differently from the other dashboards:

- It needs a Tempo data source, and shows up to 24 hours at a time, which is Tempo's default limit.
- New activity takes a minute or two to appear.
- It is empty for times when nobody had Sproot open.

### Why an automation did or didn't run

Sproot checks its automations every second, but only records a trace when an automation's conditions become met or stop being met, so the traces stay few. The dashboard's **Recent automation state changes** table lists them; click one to open it. In Explore, the Tempo search `{ name = "automation.state.change" && span.sproot.automation.id = 3 }` finds the changes of automation 3.

Each change shows the automation's name and operator, and an `automation.condition` event for each of its conditions with what it compared and whether it passed. For a sensor or output condition, `sproot.condition.observed_value` is the reading it compared and `sproot.condition.comparison_value` the value it compared against.

The same trace shows what the outputs did about it, as `automation.output_action` spans. Their `sproot.outcome` is `applied` when the output was set, or `blocked` with a `sproot.automation.block_reason`:

| Reason           | Meaning                                                                                                  |
| ---------------- | -------------------------------------------------------------------------------------------------------- |
| `timeout`        | The output changed less than its automation timeout ago. The span says how many seconds were left.       |
| `conflict`       | Automations with actions of the same precedence asked the output for different values, so it held still. |
| `manual_control` | The output is under manual control, so automations don't change it.                                      |

An output that is set when its timeout runs out records an `applied` span of its own. The **Automation output actions** panel counts these outcomes per output.

## Alerts

The alert rules, also in the Sproot folder, each watch for something you would notice in the greenhouse:

| Alert                                  | Fires when                                                                                                       |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Sproot server is not reporting         | No telemetry has arrived for about 5 minutes.                                                                    |
| Sensor is not reading                  | A sensor has not produced a reading for 15 minutes, because every read failed or never finished.                 |
| Output is not switching                | An output failed to change state.                                                                                |
| ESP32 subcontroller is disconnected    | A subcontroller has been disconnected for 5 minutes.                                                             |
| ESP32 requests are failing             | More than 10% of a subcontroller's requests timed out or lost the connection over 15 minutes.                    |
| Scheduled job is overrunning           | A job, such as the automation check, is taking longer than its schedule allows.                                  |
| Scheduled job is failing               | A scheduled job failed.                                                                                          |
| Event handler is failing               | A service failed to react to a change inside Sproot, such as an automation action or a settings update.          |
| API is returning server errors         | More than 5% of API requests have failed for 5 minutes.                                                          |
| Database job is failing                | One of the database's background jobs, which keep the history charts up to date and delete old readings, failed. |
| Backup is overdue                      | No backup has been completed for 26 hours. It stays quiet until the first backup exists.                         |
| Disk is almost full                    | Less than 10% of the disk Sproot stores its data on has been free for 15 minutes.                                |
| Camera is not taking images            | Sproot has asked a camera for images for 15 minutes and received none.                                           |
| Postgres is not answering              | The database has not answered the server for several minutes.                                                    |
| Postgres is running out of connections | More than 80% of the connections Postgres accepts have been in use for 5 minutes.                                |
| Notifications are not being delivered  | A notification to one of your destinations failed or expired.                                                    |
| Heartbeat pings are failing            | At least 3 of Sproot's pings to its outside watchdog failed or were held back within 10 minutes.                 |
| Many logins are failing                | At least 10 attempts to log in failed within 15 minutes.                                                         |

Firing alerts show under **Alerting** in Grafana. To be notified, add a contact point (email, Discord, a phone app and so on) under **Alerting → Contact points** and point the default notification policy at it.

### Know when Grafana stops

The alerts run inside Grafana, so if the computer running Grafana goes down, or Grafana can no longer send notifications, nothing tells you. To cover that, Grafana can send a heartbeat every 5 minutes to an outside service that alerts you when the heartbeats stop, such as [Healthchecks.io](https://healthchecks.io/). The service must accept a `POST` request to a URL it gives you.

1. In the heartbeat service, create a check with a period of 5 minutes and a grace time of at least 5 minutes, and copy its URL.
2. Add these two lines to the `docker run` command that starts the backend, and start it again:

   ```bash
   -e SPROOT_HEARTBEAT_URL=<the check's URL> \
   -v "$PWD/observability/grafana/provisioning/alerting/sproot-watchdog.yaml:/otel-lgtm/grafana/conf/provisioning/alerting/sproot-watchdog.yaml:ro" \
   ```

This adds a **Sproot watchdog** alert that is always firing, and a **Sproot heartbeat** contact point that it goes to directly, every 5 minutes. It shows as firing in Grafana; that is expected. It does not reach your other contact points. The check then fails if Grafana, the Prometheus it reads, or its notifications stop working.

Keep the URL out of files you share: anyone who has it can send heartbeats for your check.

## Using your own Grafana

If you already run Grafana, Prometheus, Tempo and Loki, you can use the same files:

- **Dashboards**: import the files in `observability/grafana/dashboards` under **Dashboards → New → Import**, or mount the folder and the dashboard provisioning file as in the command above, at your Grafana's provisioning path (usually `/etc/grafana/provisioning`).
- **Alert rules**: mount `observability/grafana/provisioning/alerting/sproot.yaml` in your provisioning folder's `alerting` folder, and `sproot-watchdog.yaml` too if you set `SPROOT_HEARTBEAT_URL` in Grafana's environment. The rules read the Prometheus data source whose uid is `prometheus`; if yours has a different uid, change `datasourceUid` in the file.

Sproot sends its metrics over OTLP, so Prometheus needs its OTLP receiver turned on (`--web.enable-otlp-receiver`), or an OpenTelemetry Collector in front of it. The dashboard and alerts use the names Prometheus gives OTLP metrics by default, with units added, such as `http_server_request_duration_seconds`.
