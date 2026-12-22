#!/usr/bin/python3

import argparse
import asyncio
from concurrent.futures import TimeoutError as FuturesTimeoutError
from contextlib import asynccontextmanager
from copy import deepcopy
from dataclasses import dataclass
from datetime import datetime, timezone
import io
import logging
import os
import signal
from threading import Condition, Lock, RLock
from typing import Optional

import uvicorn
from fastapi import FastAPI, HTTPException, Response
from fastapi.responses import StreamingResponse
from opentelemetry import metrics, trace
from picamera2 import Picamera2
from picamera2.encoders import MJPEGEncoder
from picamera2.outputs import FileOutput

from camera_metrics import (
    METER_NAME,
    CameraMetrics,
    CameraSnapshot,
    observe_camera,
    observe_process,
)
from interservice_auth import InterserviceAuthMiddleware, load_key
from telemetry import TRACER_NAME, create_instance_id, start_telemetry


DEFAULT_VIDEO_RESOLUTION = "1280x960"
DEFAULT_FPS = 30
DEFAULT_PORT = 3002
DEFAULT_DISABLE_STREAM = False
DEFAULT_REQUIRE_AUTHENTICATION = False
DEFAULT_SHUTDOWN_TIMEOUT_SECONDS = 10
DEFAULT_STALL_TIMEOUT_SECONDS = 8
DEFAULT_WATCHDOG_INTERVAL_SECONDS = 1
DEFAULT_MAX_RECOVERY_FAILURES = 3
FRAME_WAIT_TIMEOUT_SECONDS = 5


class CameraOperationTimeoutError(RuntimeError):
    pass


def parse_resolution(value: Optional[str]) -> Optional[tuple[int, int]]:
    if value is None:
        return None

    normalized = value.strip()
    if normalized == "":
        return None

    width_text, separator, height_text = normalized.lower().partition("x")
    if separator == "" or width_text == "" or height_text == "":
        raise argparse.ArgumentTypeError(
            f"Invalid resolution '{value}'. Expected WIDTHxHEIGHT."
        )

    try:
        width = int(width_text)
        height = int(height_text)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(
            f"Invalid resolution '{value}'. Width and height must be integers."
        ) from exc

    if width < 1 or height < 1:
        raise argparse.ArgumentTypeError(
            f"Invalid resolution '{value}'. Width and height must be positive integers."
        )

    return (width, height)


def parse_positive_int(value: str, name: str, minimum: int, maximum: int) -> int:
    try:
        parsed = int(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"{name} must be an integer.") from exc

    if parsed < minimum or parsed > maximum:
        raise argparse.ArgumentTypeError(
            f"{name} must be between {minimum} and {maximum}."
        )

    return parsed


def parse_bool(value: str, name: str) -> bool:
    normalized = value.strip().lower()
    if normalized in {"1", "true", "yes", "on"}:
        return True
    if normalized in {"0", "false", "no", "off"}:
        return False

    raise argparse.ArgumentTypeError(
        f"{name} must be one of true/false, yes/no, on/off, or 1/0."
    )


def get_env_or_default(name: str, default: Optional[str]) -> Optional[str]:
    value = os.environ.get(name)
    if value is None:
        return default
    return value


def build_argument_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Sproot camera service")
    parser.add_argument(
        "--imageResolution",
        type=parse_resolution,
        default=parse_resolution(get_env_or_default("CAMERA_IMAGE_RESOLUTION", None)),
        help="Full-resolution capture size in WIDTHxHEIGHT format (defaults to sensor resolution).",
    )
    parser.add_argument(
        "--videoResolution",
        type=parse_resolution,
        default=parse_resolution(
            get_env_or_default("CAMERA_VIDEO_RESOLUTION", DEFAULT_VIDEO_RESOLUTION)
        ),
        help="Low-resolution stream size in WIDTHxHEIGHT format.",
    )
    parser.add_argument(
        "--fps",
        type=lambda value: parse_positive_int(value, "fps", 1, 60),
        default=parse_positive_int(
            get_env_or_default("CAMERA_FPS", str(DEFAULT_FPS)), "fps", 1, 60
        ),
        help="Stream frames per second.",
    )
    parser.add_argument(
        "--port",
        type=lambda value: parse_positive_int(value, "port", 1, 65535),
        default=parse_positive_int(
            get_env_or_default("CAMERA_PORT", str(DEFAULT_PORT)), "port", 1, 65535
        ),
        help="HTTP port.",
    )
    parser.add_argument(
        "--disableStream",
        type=lambda value: parse_bool(value, "disableStream"),
        default=parse_bool(
            get_env_or_default(
                "CAMERA_DISABLE_STREAM", str(DEFAULT_DISABLE_STREAM).lower()
            ),
            "disableStream",
        ),
        help="Disable the MJPEG livestream and only keep still capture enabled.",
    )
    parser.add_argument(
        "--requireAuthentication",
        type=lambda value: parse_bool(value, "requireAuthentication"),
        default=parse_bool(
            get_env_or_default(
                "CAMERA_REQUIRE_AUTHENTICATION",
                str(DEFAULT_REQUIRE_AUTHENTICATION).lower(),
            ),
            "requireAuthentication",
        ),
        help="Answer only requests from a Sproot server with the same key.",
    )
    parser.add_argument(
        "--shutdownTimeoutSeconds",
        type=lambda value: parse_positive_int(
            value, "shutdownTimeoutSeconds", 1, 300
        ),
        default=parse_positive_int(
            get_env_or_default(
                "CAMERA_GRACEFUL_SHUTDOWN_TIMEOUT",
                str(DEFAULT_SHUTDOWN_TIMEOUT_SECONDS),
            ),
            "shutdownTimeoutSeconds",
            1,
            300,
        ),
        help="Uvicorn graceful shutdown timeout in seconds.",
    )
    parser.add_argument(
        "--stallTimeoutSeconds",
        type=lambda value: parse_positive_int(value, "stallTimeoutSeconds", 1, 300),
        default=parse_positive_int(
            get_env_or_default(
                "CAMERA_STALL_TIMEOUT_SECONDS",
                str(DEFAULT_STALL_TIMEOUT_SECONDS),
            ),
            "stallTimeoutSeconds",
            1,
            300,
        ),
        help="How long to wait without a frame before resetting the camera pipeline.",
    )
    parser.add_argument(
        "--watchdogIntervalSeconds",
        type=lambda value: parse_positive_int(
            value, "watchdogIntervalSeconds", 1, 300
        ),
        default=parse_positive_int(
            get_env_or_default(
                "CAMERA_WATCHDOG_INTERVAL_SECONDS",
                str(DEFAULT_WATCHDOG_INTERVAL_SECONDS),
            ),
            "watchdogIntervalSeconds",
            1,
            300,
        ),
        help="How often the watchdog checks camera frame activity.",
    )
    parser.add_argument(
        "--maxRecoveryFailures",
        type=lambda value: parse_positive_int(value, "maxRecoveryFailures", 1, 100),
        default=parse_positive_int(
            get_env_or_default(
                "CAMERA_MAX_RECOVERY_FAILURES",
                str(DEFAULT_MAX_RECOVERY_FAILURES),
            ),
            "maxRecoveryFailures",
            1,
            100,
        ),
        help="How many consecutive recovery failures to tolerate before terminating the process.",
    )
    return parser


@dataclass(frozen=True)
class CameraSettings:
    image_resolution: Optional[tuple[int, int]]
    video_resolution: tuple[int, int]
    fps: int
    port: int
    disable_stream: bool
    require_authentication: bool
    shutdown_timeout_seconds: int
    stall_timeout_seconds: int
    watchdog_interval_seconds: int
    max_recovery_failures: int


def load_settings() -> CameraSettings:
    args = build_argument_parser().parse_args()
    return CameraSettings(
        image_resolution=args.imageResolution,
        video_resolution=args.videoResolution,
        fps=args.fps,
        port=args.port,
        disable_stream=args.disableStream,
        require_authentication=args.requireAuthentication,
        shutdown_timeout_seconds=args.shutdownTimeoutSeconds,
        stall_timeout_seconds=args.stallTimeoutSeconds,
        watchdog_interval_seconds=args.watchdogIntervalSeconds,
        max_recovery_failures=args.maxRecoveryFailures,
    )


class LatestFrameBuffer(io.BufferedIOBase):
    def __init__(self) -> None:
        self.condition = Condition()
        self.frame: Optional[bytes] = None
        self.frame_count = 0
        self.last_frame_at: Optional[datetime] = None
        self.last_frame_bytes = 0
        self.closed_for_streaming = False

    def write(self, buf) -> int:
        with self.condition:
            if self.closed_for_streaming:
                return 0
            self.frame = buf
            self.frame_count += 1
            self.last_frame_at = datetime.now(timezone.utc)
            self.last_frame_bytes = len(buf)
            self.condition.notify_all()
        return len(buf)

    def close_stream(self) -> None:
        with self.condition:
            self.closed_for_streaming = True
            self.condition.notify_all()

    def open_stream(self) -> None:
        with self.condition:
            self.closed_for_streaming = False

    def reset_activity(self, clear_frame: bool) -> None:
        with self.condition:
            self.last_frame_at = None
            self.last_frame_bytes = 0
            if clear_frame:
                self.frame = None

    def wait_for_next_frame(
        self, last_frame_count: int, timeout_seconds: float
    ) -> tuple[int, Optional[bytes], bool]:
        with self.condition:
            if self.frame_count == last_frame_count:
                self.condition.wait(timeout=timeout_seconds)

            if self.closed_for_streaming:
                return (last_frame_count, None, True)

            if self.frame_count == last_frame_count or self.frame is None:
                return (last_frame_count, None, False)

            return (self.frame_count, self.frame, False)


class CameraService:
    def __init__(self, settings: CameraSettings, camera_metrics: CameraMetrics) -> None:
        self.settings = settings
        self._metrics = camera_metrics
        self.output = LatestFrameBuffer()
        self._lock = RLock()
        self._camera_operation_lock = Lock()
        self._picam2: Optional[Picamera2] = None
        self._camera_started = False
        self._recording_started = False
        self._main_resolution: Optional[tuple[int, int]] = None
        self._pipeline_started_at: Optional[datetime] = None
        self._state = "starting"
        self._recovery_attempts = 0
        self._consecutive_recovery_failures = 0
        self._last_recovery_started_at: Optional[datetime] = None
        self._last_recovery_succeeded_at: Optional[datetime] = None
        self._last_recovery_error: Optional[str] = None
        self._last_camera_activity_at: Optional[datetime] = None
        self._active_operation_name: Optional[str] = None
        self._active_operation_started_at: Optional[datetime] = None
        self._last_capture_started_at: Optional[datetime] = None
        self._last_capture_completed_at: Optional[datetime] = None
        self._last_capture_error: Optional[str] = None

    def _record_camera_activity(self, request) -> None:
        del request
        with self._lock:
            self._last_camera_activity_at = datetime.now(timezone.utc)

    @property
    def is_running(self) -> bool:
        with self._lock:
            return self._picam2 is not None and self._camera_started

    @property
    def main_resolution(self) -> Optional[tuple[int, int]]:
        with self._lock:
            return self._main_resolution

    def _mark_operation_started(self, name: str) -> datetime:
        started_at = datetime.now(timezone.utc)
        with self._lock:
            self._active_operation_name = name
            self._active_operation_started_at = started_at
            if name == "capture":
                self._last_capture_started_at = started_at
                self._last_capture_error = None
        return started_at

    def _mark_operation_finished(
        self,
        name: str,
        *,
        completed_at: Optional[datetime] = None,
        error: Optional[Exception] = None,
    ) -> None:
        with self._lock:
            if self._active_operation_name == name:
                self._active_operation_name = None
                self._active_operation_started_at = None

            if name == "capture":
                if completed_at is not None:
                    self._last_capture_completed_at = completed_at
                if error is not None:
                    self._last_capture_error = str(error)

    def start(self) -> None:
        with self._camera_operation_lock:
            with self._lock:
                self.output.open_stream()
                self.output.reset_activity(clear_frame=True)
                self._state = "starting"
            self._start_pipeline_locked()

    def _start_pipeline_locked(self) -> None:
        logging.info("Initializing Picamera2")
        picam2 = Picamera2()
        picam2.post_callback = self._record_camera_activity
        try:
            main_resolution = self.settings.image_resolution or tuple(picam2.sensor_resolution)
            frame_duration = int(1_000_000 / self.settings.fps)
            exposure_time = 8333
            main_stream = {"size": main_resolution, "format": "RGB888"}
            controls = {
                "FrameDurationLimits": (frame_duration, frame_duration),
                "ExposureTime": exposure_time,
            }
            if self.settings.disable_stream:
                video_config = picam2.create_video_configuration(
                    main=main_stream,
                    controls=controls,
                )
            else:
                lores_stream = {"size": self.settings.video_resolution}
                video_config = picam2.create_video_configuration(
                    main=main_stream,
                    lores=lores_stream,
                    encode="lores",
                    controls=controls,
                )
            picam2.configure(video_config)
            if self.settings.disable_stream:
                picam2.start()
            else:
                picam2.start_recording(MJPEGEncoder(), FileOutput(self.output))
        except Exception:
            try:
                picam2.close()
            except Exception:
                logging.exception("Failed to close Picamera2 after startup error")
            raise

        self._picam2 = picam2
        self._camera_started = True
        self._recording_started = not self.settings.disable_stream
        self._main_resolution = main_resolution
        self._pipeline_started_at = datetime.now(timezone.utc)
        self._last_camera_activity_at = self._pipeline_started_at
        self._state = "healthy"
        self._last_recovery_error = None
        logging.info(
            "Camera pipeline started (main=%sx%s, stream=%s, lores=%sx%s, fps=%s)",
            main_resolution[0],
            main_resolution[1],
            not self.settings.disable_stream,
            self.settings.video_resolution[0],
            self.settings.video_resolution[1],
            self.settings.fps,
        )

    def stop(self) -> None:
        with self._camera_operation_lock:
            self.output.close_stream()
            self._stop_pipeline_locked()
            with self._lock:
                self._state = "stopped"

    def _stop_pipeline_locked(self) -> None:
        if self._picam2 is None:
            self._camera_started = False
            self._recording_started = False
            self._main_resolution = None
            self._pipeline_started_at = None
            return

        logging.info("Stopping camera pipeline")
        try:
            if self._recording_started:
                self._picam2.stop_recording()
            elif self._camera_started:
                self._picam2.stop()
        finally:
            try:
                self._picam2.close()
            finally:
                self._picam2 = None
                self._camera_started = False
                self._recording_started = False
                self._main_resolution = None
                self._pipeline_started_at = None
                self._last_camera_activity_at = None

    def _format_timestamp(self, value: Optional[datetime]) -> Optional[str]:
        if value is None:
            return None
        return value.isoformat()

    def _seconds_since(self, value: Optional[datetime]) -> Optional[float]:
        if value is None:
            return None
        return (datetime.now(timezone.utc) - value).total_seconds()

    def _get_last_activity_at_locked(self) -> Optional[datetime]:
        return self._last_camera_activity_at

    def is_stalled(self) -> bool:
        with self._lock:
            if self._picam2 is None or not self._camera_started:
                return False

            active_operation_started_at = self._active_operation_started_at
            if active_operation_started_at is not None and (
                datetime.now(timezone.utc) - active_operation_started_at
            ).total_seconds() >= self.settings.stall_timeout_seconds:
                return True

            if self.settings.disable_stream:
                return False

            last_activity_at = self._get_last_activity_at_locked()
            if last_activity_at is None:
                return False

            return (
                datetime.now(timezone.utc) - last_activity_at
            ).total_seconds() >= self.settings.stall_timeout_seconds

    def has_failed(self) -> bool:
        """Whether the last recovery failed, which leaves no camera until another one succeeds."""
        with self._lock:
            return self._state == "failed"

    def recover(self, reason: str) -> bool:
        """Recreates the pipeline, unless another recovery did so while this one waited for it."""
        requested_at = datetime.now(timezone.utc)
        with self._camera_operation_lock:
            if (
                self._pipeline_started_at is not None
                and self._pipeline_started_at > requested_at
            ):
                return True

            with self._lock:
                self._state = "recovering"
                self._recovery_attempts += 1
                self._last_recovery_started_at = datetime.now(timezone.utc)
                logging.warning(
                    "Camera recovery attempt %s started: %s",
                    self._recovery_attempts,
                    reason,
                )

            try:
                self._stop_pipeline_locked()
            except Exception:
                logging.exception("Failed to stop the camera pipeline before recovery")
            self.output.reset_activity(clear_frame=True)

            try:
                self._start_pipeline_locked()
            except Exception as exc:
                with self._lock:
                    self._consecutive_recovery_failures += 1
                    self._state = "failed"
                    self._last_recovery_error = str(exc)
                    logging.exception(
                        "Camera recovery attempt %s failed (%s/%s consecutive failures)",
                        self._recovery_attempts,
                        self._consecutive_recovery_failures,
                        self.settings.max_recovery_failures,
                    )
                self._metrics.record_recovery(succeeded=False)
                return False

            with self._lock:
                self._consecutive_recovery_failures = 0
                self._last_recovery_succeeded_at = datetime.now(timezone.utc)
                logging.info(
                    "Camera recovery attempt %s succeeded", self._recovery_attempts
                )
            self._metrics.record_recovery(succeeded=True)
            return True

    def should_terminate_process(self) -> bool:
        with self._lock:
            return (
                self._consecutive_recovery_failures
                >= self.settings.max_recovery_failures
            )

    def terminate_process(self) -> None:
        logging.critical(
            "Camera recovery failed %s consecutive times; terminating process for supervisor restart",
            self.settings.max_recovery_failures,
        )
        os.kill(os.getpid(), signal.SIGTERM)

    def capture_jpeg(self) -> bytes:
        with self._metrics.time_capture(timeout_error=CameraOperationTimeoutError):
            return self._capture_jpeg()

    def _capture_jpeg(self) -> bytes:
        self._mark_operation_started("capture")
        try:
            with self._camera_operation_lock:
                with self._lock:
                    if self._picam2 is None:
                        raise RuntimeError("Camera is not initialized")
                    picam2 = self._picam2

                buffer = io.BytesIO()
                try:
                    picam2.capture_file(
                        buffer,
                        name="main",
                        format="jpeg",
                        wait=self.settings.stall_timeout_seconds,
                    )
                except FuturesTimeoutError as exc:
                    logging.error(
                        "Capture timed out after %s seconds; cancelling outstanding jobs",
                        self.settings.stall_timeout_seconds,
                    )
                    picam2.cancel_all_and_flush()
                    raise CameraOperationTimeoutError(
                        f"capture timed out after {self.settings.stall_timeout_seconds} seconds"
                    ) from exc

            completed_at = datetime.now(timezone.utc)
            with self._lock:
                self._last_camera_activity_at = completed_at
            self._mark_operation_finished("capture", completed_at=completed_at)
            return buffer.getvalue()
        except Exception as exc:
            self._mark_operation_finished("capture", error=exc)
            raise

    def get_snapshot(self) -> CameraSnapshot:
        with self._lock:
            state = self._state
        return CameraSnapshot(
            state=state,
            frame_count=self.output.frame_count,
            last_frame_bytes=self.output.last_frame_bytes,
            target_fps=None if self.settings.disable_stream else self.settings.fps,
        )

    def get_health(self) -> dict:
        with self._lock:
            last_activity_at = self._get_last_activity_at_locked()
            return {
                "status": self._state,
                "camera": {
                    "initialized": self._picam2 is not None,
                    "started": self._camera_started,
                    "recording": self._recording_started,
                    "imageResolution": self._main_resolution,
                    "videoResolution": self.settings.video_resolution,
                    "fps": self.settings.fps,
                    "pipelineStartedAt": self._format_timestamp(
                        self._pipeline_started_at
                    ),
                },
                "stream": {
                    "enabled": not self.settings.disable_stream,
                    "hasFrame": self.output.frame is not None,
                    "frameCount": self.output.frame_count,
                    "lastFrameAt": self._format_timestamp(self.output.last_frame_at),
                    "lastFrameBytes": self.output.last_frame_bytes,
                    "secondsSinceLastFrame": self._seconds_since(
                        self.output.last_frame_at
                    ),
                    "secondsSinceLastActivity": self._seconds_since(last_activity_at),
                    "stalled": self._picam2 is not None
                    and self._camera_started
                    and self.is_stalled(),
                },
                "recovery": {
                    "attempts": self._recovery_attempts,
                    "consecutiveFailures": self._consecutive_recovery_failures,
                    "maxFailures": self.settings.max_recovery_failures,
                    "lastStartedAt": self._format_timestamp(
                        self._last_recovery_started_at
                    ),
                    "lastSucceededAt": self._format_timestamp(
                        self._last_recovery_succeeded_at
                    ),
                    "lastError": self._last_recovery_error,
                },
                "capture": {
                    "activeOperation": self._active_operation_name,
                    "activeOperationStartedAt": self._format_timestamp(
                        self._active_operation_started_at
                    ),
                    "lastStartedAt": self._format_timestamp(
                        self._last_capture_started_at
                    ),
                    "lastCompletedAt": self._format_timestamp(
                        self._last_capture_completed_at
                    ),
                    "lastError": self._last_capture_error,
                },
                "watchdog": {
                    "intervalSeconds": self.settings.watchdog_interval_seconds,
                    "stallTimeoutSeconds": self.settings.stall_timeout_seconds,
                },
            }


settings = load_settings()
meter = metrics.get_meter(METER_NAME)
camera_metrics = CameraMetrics(meter)
camera_service = CameraService(settings, camera_metrics)
observe_camera(meter, camera_service.get_snapshot)
observe_process(meter)


async def recover_camera(reason: str) -> bool:
    recovered = await asyncio.to_thread(camera_service.recover, reason)
    if not recovered and camera_service.should_terminate_process():
        camera_service.terminate_process()
    return recovered


async def camera_watchdog_loop() -> None:
    while True:
        try:
            await asyncio.sleep(settings.watchdog_interval_seconds)
            if camera_service.has_failed():
                await recover_camera("the previous recovery failed")
            elif camera_service.is_stalled():
                await recover_camera(
                    f"no frame received for at least {settings.stall_timeout_seconds} seconds"
                )
        except asyncio.CancelledError:
            return
        except Exception:
            logging.exception("Camera watchdog loop failed")
            await asyncio.sleep(0.5)


@asynccontextmanager
async def lifespan(app: FastAPI):
    watchdog_task: Optional[asyncio.Task[None]] = None
    try:
        camera_service.start()
        watchdog_task = asyncio.create_task(camera_watchdog_loop())
        yield
    finally:
        if watchdog_task is not None:
            watchdog_task.cancel()
            try:
                await watchdog_task
            except asyncio.CancelledError:
                pass
        try:
            camera_service.stop()
        except Exception:
            logging.exception("Camera shutdown failed")
        if camera_telemetry is not None:
            camera_telemetry.shutdown()


app = FastAPI(title="Sproot Camera Service", lifespan=lifespan)
if settings.require_authentication:
    app.add_middleware(InterserviceAuthMiddleware, key=load_key())
camera_telemetry = start_telemetry(app, create_instance_id(settings.port))
tracer = trace.get_tracer(TRACER_NAME)


async def generate_mjpeg_stream():
    with camera_metrics.track_stream_connection():
        frame_count = 0
        while True:
            try:
                frame_count, frame, stream_closed = await asyncio.to_thread(
                    camera_service.output.wait_for_next_frame,
                    frame_count,
                    FRAME_WAIT_TIMEOUT_SECONDS,
                )
                if stream_closed:
                    return
                if frame is None:
                    await asyncio.sleep(0)
                    continue

                yield b"--FRAME\r\n"
                yield b"Content-Type: image/jpeg\r\n"
                yield f"Content-Length: {len(frame)}\r\n\r\n".encode()
                yield frame
                yield b"\r\n"
                camera_metrics.record_frame_sent(len(frame))
                await asyncio.sleep(0)
            except asyncio.CancelledError:
                return
            except Exception:
                logging.exception("Error while streaming MJPEG frame")
                await asyncio.sleep(0.1)


@app.get("/capture")
async def capture():
    try:
        with tracer.start_as_current_span("camera.capture") as span:
            image = await asyncio.to_thread(camera_service.capture_jpeg)
            span.set_attribute("sproot.camera.image.size", len(image))
        return Response(content=image, media_type="image/jpeg")
    except CameraOperationTimeoutError as exc:
        logging.warning("Capture pipeline timed out, attempting recovery")
        await recover_camera(str(exc))
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        logging.exception("Capture failed")
        raise HTTPException(status_code=500, detail=f"Capture failed: {exc}") from exc


@app.get("/stream.mjpg")
async def stream():
    if settings.disable_stream:
        raise HTTPException(status_code=404, detail="Livestream is disabled")

    return StreamingResponse(
        generate_mjpeg_stream(), media_type="multipart/x-mixed-replace; boundary=FRAME"
    )


@app.get("/health")
async def health():
    return camera_service.get_health()


def main() -> None:
    logging.basicConfig(
        level=os.environ.get("CAMERA_LOG_LEVEL", "INFO").upper(),
        format="%(asctime)s %(levelname)s %(message)s",
    )
    # After basicConfig, which adds the console handler only while the root logger has none.
    if camera_telemetry is not None:
        logging.getLogger().addHandler(camera_telemetry.create_logging_handler())
    log_config = deepcopy(uvicorn.config.LOGGING_CONFIG)
    log_config["formatters"]["default"]["fmt"] = (
        "%(asctime)s %(levelprefix)s %(message)s"
    )
    log_config["formatters"]["access"]["fmt"] = (
        '%(asctime)s %(levelprefix)s %(client_addr)s - "%(request_line)s" %(status_code)s'
    )
    log_config["formatters"]["default"]["datefmt"] = "%Y-%m-%d %H:%M:%S"
    log_config["formatters"]["access"]["datefmt"] = "%Y-%m-%d %H:%M:%S"
    config = uvicorn.Config(
        app,
        host="0.0.0.0",
        port=settings.port,
        timeout_graceful_shutdown=settings.shutdown_timeout_seconds,
        log_config=log_config,
    )
    try:
        uvicorn.Server(config).run()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()