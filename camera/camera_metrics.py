"""OpenTelemetry metrics describing the camera and the process that runs it."""

import os
import re
import time
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Callable, Iterable, Iterator, Optional

from opentelemetry.metrics import CallbackOptions, Meter, Observation

METER_NAME = "sproot-camera"
OUTCOME_ATTRIBUTE = "sproot.outcome"
STATE_ATTRIBUTE = "sproot.camera.state"
CAMERA_STATES = ("starting", "healthy", "recovering", "failed", "stopped")
CAPTURE_BUCKETS_SECONDS = (0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 8, 15, 30)
PROCESS_STATUS_PATH = "/proc/self/status"


@dataclass(frozen=True)
class CameraSnapshot:
    state: str
    frame_count: int
    last_frame_bytes: int
    # None when the livestream is off, since the camera then encodes no frames.
    target_fps: Optional[int]


class CameraMetrics:
    """Metrics recorded as things happen. They do nothing while telemetry is off."""

    def __init__(self, meter: Meter) -> None:
        self._captures = meter.create_histogram(
            "sproot.camera.capture.duration",
            unit="s",
            description="Time taken to capture a still image, including any wait for the camera.",
            explicit_bucket_boundaries_advisory=CAPTURE_BUCKETS_SECONDS,
        )
        self._recoveries = meter.create_counter(
            "sproot.camera.recoveries",
            unit="{recovery}",
            description="Times the camera was restarted because it stopped responding.",
        )
        self._stream_connections = meter.create_up_down_counter(
            "sproot.camera.stream.connections",
            unit="{connection}",
            description="Connections reading the livestream.",
        )
        self._stream_sent = meter.create_counter(
            "sproot.camera.stream.sent",
            unit="By",
            description="Image data sent to livestream connections.",
        )

    @contextmanager
    def time_capture(self, timeout_error: type[Exception]) -> Iterator[None]:
        """Records how long the block takes, as a timeout when it raises `timeout_error`."""
        started_at = time.monotonic()
        outcome = "failure"
        try:
            yield
            outcome = "success"
        except timeout_error:
            outcome = "timeout"
            raise
        finally:
            self._captures.record(time.monotonic() - started_at, {OUTCOME_ATTRIBUTE: outcome})

    def record_recovery(self, succeeded: bool) -> None:
        self._recoveries.add(1, {OUTCOME_ATTRIBUTE: "success" if succeeded else "failure"})

    @contextmanager
    def track_stream_connection(self) -> Iterator[None]:
        self._stream_connections.add(1)
        try:
            yield
        finally:
            self._stream_connections.add(-1)

    def record_frame_sent(self, size: int) -> None:
        self._stream_sent.add(size)


def observe_camera(meter: Meter, get_snapshot: Callable[[], CameraSnapshot]) -> None:
    """Reads the camera's state and frames each time metrics are collected."""

    def observe_state(_options: CallbackOptions) -> Iterable[Observation]:
        current = get_snapshot().state
        return [
            Observation(int(state == current), {STATE_ATTRIBUTE: state}) for state in CAMERA_STATES
        ]

    def observe_target(_options: CallbackOptions) -> Iterable[Observation]:
        target = get_snapshot().target_fps
        return [] if target is None else [Observation(target)]

    meter.create_observable_gauge(
        "sproot.camera.state",
        [observe_state],
        unit="{camera}",
        description="Whether the camera is in each state: 1 for the current one.",
    )
    meter.create_observable_counter(
        "sproot.camera.frames",
        [lambda _options: [Observation(get_snapshot().frame_count)]],
        unit="{frame}",
        description="Frames the camera produced for the livestream.",
    )
    meter.create_observable_gauge(
        "sproot.camera.frame.size",
        [lambda _options: [Observation(get_snapshot().last_frame_bytes)]],
        unit="By",
        description="Size of the newest livestream frame.",
    )
    meter.create_observable_gauge(
        "sproot.camera.frame.target_rate",
        [observe_target],
        unit="{frame}/s",
        description="Frame rate the camera is set to produce.",
    )


def observe_process(meter: Meter) -> None:
    """Reads this process's CPU time and memory each time metrics are collected."""

    def observe_cpu(_options: CallbackOptions) -> Iterable[Observation]:
        times = os.times()
        return [
            Observation(times.user, {"process.cpu.state": "user"}),
            Observation(times.system, {"process.cpu.state": "system"}),
        ]

    def observe_memory(_options: CallbackOptions) -> Iterable[Observation]:
        resident = read_resident_bytes()
        return [] if resident is None else [Observation(resident)]

    meter.create_observable_counter(
        "process.cpu.time", [observe_cpu], unit="s", description="CPU time used by the process."
    )
    meter.create_observable_up_down_counter(
        "process.memory.usage",
        [observe_memory],
        unit="By",
        description="Physical memory used by the process.",
    )


def read_resident_bytes(path: str = PROCESS_STATUS_PATH) -> Optional[int]:
    """Returns None on systems without /proc."""
    try:
        with open(path, encoding="utf-8") as status:
            match = re.search(r"^VmRSS:\s+(\d+) kB$", status.read(), re.MULTILINE)
    except OSError:
        return None
    return int(match.group(1)) * 1024 if match else None
