# Sproot Camera Service

Standalone HTTP camera service for Picamera2/libcamera hardware.

## Endpoints

- `GET /stream.mjpg` returns `404` when livestreaming is disabled
- `GET /capture`
- `GET /health`

Every endpoint is open unless `CAMERA_REQUIRE_AUTHENTICATION` is `true`. With it on, a request needs an
`Authorization: Bearer <token>` header, and gets `401` without a valid one. The token is the hex
HMAC-SHA256 of the current UTC time, rounded to the nearest hour (`2026-01-01T10:00:00.000Z`), keyed
with `INTERSERVICE_AUTHENTICATION_KEY`. The previous and next hour's tokens are also accepted, so the
two clocks can be up to an hour apart. The token keeps the key off the network, but nothing is encrypted:
over plain HTTP, someone able to capture the network's traffic can see the video, and can use a captured
token for up to three hours.

## Configuration

- `CAMERA_REQUIRE_AUTHENTICATION` as `true` or `false`, `false` by default
- `INTERSERVICE_AUTHENTICATION_KEY`, the same as the Sproot server's; required when authentication is on
- `CAMERA_IMAGE_RESOLUTION` in `WIDTHxHEIGHT` format, optional
- `CAMERA_VIDEO_RESOLUTION` in `WIDTHxHEIGHT` format
- `CAMERA_FPS`
- `CAMERA_PORT`
- `CAMERA_DISABLE_STREAM` as `true` or `false`
- `CAMERA_GRACEFUL_SHUTDOWN_TIMEOUT`
- `CAMERA_STALL_TIMEOUT_SECONDS`
- `CAMERA_WATCHDOG_INTERVAL_SECONDS`
- `CAMERA_MAX_RECOVERY_FAILURES`

## Telemetry

Telemetry is off unless `OTEL_EXPORTER_OTLP_ENDPOINT` is set; the other standard `OTEL_*` variables
also apply. The service is named `sproot-camera` unless `OTEL_SERVICE_NAME` says otherwise. Its
`service.instance.id`, which tells cameras apart, is the host name and port unless
`OTEL_RESOURCE_ATTRIBUTES` sets it, and its version comes from `SPROOT_VERSION`, which release images set. Traces, metrics and log records go to the
endpoint; a log record written during a traced request carries its trace context.

By default the service records a request only when it arrives with a sampled W3C `traceparent`
header, so it joins traces that the Sproot server starts (such as a timelapse capture) and starts
none of its own. `OTEL_TRACES_SAMPLER` replaces that default. `/stream.mjpg` is never traced.

Metrics cover the camera (state, frames, capture times, recoveries, livestream connections and data
sent) and the process (CPU time and memory). They are defined in `camera_metrics.py`.

## Health and Recovery

When livestreaming is enabled, the service tracks when the MJPEG encoder last produced a frame.
If the camera stops producing frames for longer than `CAMERA_STALL_TIMEOUT_SECONDS`, a watchdog
fully recreates the Picamera2 pipeline while preserving the existing dual-stream layout:

- main stream for `/capture`
- lores stream for `/stream.mjpg`

`GET /health` reports `starting`, `healthy`, `recovering`, or `failed`, plus the last frame time
and recovery counters. It also reports whether livestreaming and the watchdog are enabled. If
recovery fails, the watchdog tries again every `CAMERA_WATCHDOG_INTERVAL_SECONDS`, and after
`CAMERA_MAX_RECOVERY_FAILURES` failures in a row the process terminates so a container supervisor
such as Docker can restart it.

## Package Policy

The container image intentionally uses the Raspberry Pi distribution camera packages such as
`python3-picamera2` instead of mixing independently installed Picamera2/libcamera versions from
`pip`. Keep the base image updated so camera stack fixes from Raspberry Pi and Debian are picked up.

## Tests

The tests run without camera hardware:

```bash
cd camera
pip install -r requirements-test.txt
python3 -m unittest -v
```

For a coverage report, run `npm run coverage:camera` from the repository root.

## Local Run

```bash
cd camera
source ../.camera-venv/bin/activate
python3 server.py
```