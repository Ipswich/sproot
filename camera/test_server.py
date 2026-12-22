import argparse
import asyncio
import importlib
import logging
import os
import sys
import threading
import types
import unittest
from concurrent.futures import TimeoutError as FuturesTimeoutError
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from unittest import mock

from fastapi.testclient import TestClient

SETTINGS = {"CAMERA_STALL_TIMEOUT_SECONDS": "3", "CAMERA_MAX_RECOVERY_FAILURES": "3"}


class FakePicamera2:
    """Stands in for the camera. `failures` errors are raised by the next cameras to be opened."""

    failures: list[Exception] = []
    stop_error: Exception | None = None
    capture_error: Exception | None = None
    opened = 0
    cancelled = 0
    sensor_resolution = (1920, 1080)

    def __init__(self):
        type(self).opened += 1
        if self.failures:
            raise self.failures.pop(0)

    def create_video_configuration(self, **config):
        return config

    def configure(self, config):
        pass

    def start_recording(self, encoder, output):
        pass

    def start(self):
        pass

    def stop(self):
        pass

    def stop_recording(self):
        if self.stop_error is not None:
            raise self.stop_error

    def close(self):
        pass

    def cancel_all_and_flush(self):
        type(self).cancelled += 1

    def capture_file(self, buffer, **options):
        if self.capture_error is not None:
            raise self.capture_error
        buffer.write(b"jpeg")


def import_server() -> types.ModuleType:
    """Imports the service without Picamera2, which only installs on a Raspberry Pi."""
    modules = {
        "picamera2": types.SimpleNamespace(Picamera2=FakePicamera2),
        "picamera2.encoders": types.SimpleNamespace(MJPEGEncoder=mock.Mock()),
        "picamera2.outputs": types.SimpleNamespace(FileOutput=mock.Mock()),
    }
    with (
        mock.patch.dict(sys.modules, modules),
        mock.patch.dict(os.environ, SETTINGS, clear=True),
        mock.patch.object(sys, "argv", ["server.py"]),
    ):
        return importlib.import_module("server")


server = import_server()


class RecoveryTestCase(unittest.TestCase):
    def setUp(self):
        logging.disable(logging.CRITICAL)
        self.addCleanup(logging.disable, logging.NOTSET)
        FakePicamera2.failures = []
        FakePicamera2.stop_error = None
        FakePicamera2.capture_error = None
        FakePicamera2.opened = 0
        FakePicamera2.cancelled = 0
        self.service = server.CameraService(server.settings, mock.MagicMock())
        self.service.start()

    def fail_next_starts(self, count: int) -> None:
        FakePicamera2.failures = [RuntimeError("Device or resource busy")] * count


class RecoverTests(RecoveryTestCase):
    def test_a_failed_recovery_leaves_the_camera_failed_until_one_succeeds(self):
        self.fail_next_starts(1)

        self.assertFalse(self.service.recover("stalled"))
        self.assertTrue(self.service.has_failed())
        with self.assertRaisesRegex(RuntimeError, "Camera is not initialized"):
            self.service.capture_jpeg()

        self.assertTrue(self.service.recover("the previous recovery failed"))
        self.assertFalse(self.service.has_failed())
        self.assertEqual(self.service.capture_jpeg(), b"jpeg")

    def test_starts_a_new_camera_when_the_old_one_does_not_stop(self):
        FakePicamera2.stop_error = RuntimeError("encoder is gone")

        self.assertTrue(self.service.recover("stalled"))

        self.assertEqual(FakePicamera2.opened, 2)
        self.assertEqual(self.service.capture_jpeg(), b"jpeg")

    def test_does_not_restart_a_camera_that_recovered_while_waiting(self):
        self.service._camera_operation_lock.acquire()
        results = []
        waiting = threading.Thread(
            target=lambda: results.append(self.service.recover("stalled")), daemon=True
        )
        with mock.patch.object(server, "datetime", wraps=datetime) as clock:
            asked = threading.Event()

            def now(zone):
                asked.set()
                return datetime.now(zone)

            clock.now.side_effect = now
            waiting.start()
            self.assertTrue(asked.wait(5))
        self.service._pipeline_started_at = datetime.now(timezone.utc) + timedelta(seconds=1)
        self.service._camera_operation_lock.release()
        waiting.join(5)

        self.assertEqual(results, [True])
        self.assertEqual(FakePicamera2.opened, 1)


class WatchdogTests(RecoveryTestCase):
    def run_watchdog(self, checks: int) -> mock.Mock:
        """Runs the watchdog for a number of checks, and returns the stand-in for ending the process."""
        remaining = iter(range(checks))

        async def sleep(_seconds):
            if next(remaining, None) is None:
                raise asyncio.CancelledError

        with (
            mock.patch.object(server, "camera_service", self.service),
            mock.patch.object(server.asyncio, "sleep", sleep),
            mock.patch.object(self.service, "terminate_process") as terminate,
        ):
            asyncio.run(server.camera_watchdog_loop())
        return terminate

    def test_leaves_a_healthy_camera_alone(self):
        self.run_watchdog(checks=3)

        self.assertEqual(FakePicamera2.opened, 1)

    def test_retries_after_a_failed_recovery(self):
        self.fail_next_starts(2)
        self.service._last_camera_activity_at -= timedelta(seconds=10)

        terminate = self.run_watchdog(checks=3)

        self.assertFalse(self.service.has_failed())
        self.assertEqual(self.service.capture_jpeg(), b"jpeg")
        terminate.assert_not_called()

    def test_keeps_checking_after_an_unexpected_error(self):
        with mock.patch.object(
            self.service, "has_failed", side_effect=[RuntimeError("unexpected"), False]
        ) as has_failed:
            self.run_watchdog(checks=3)

        self.assertEqual(has_failed.call_count, 2)

    def test_ends_the_process_when_recovery_keeps_failing(self):
        self.fail_next_starts(3)
        self.service._last_camera_activity_at -= timedelta(seconds=10)

        terminate = self.run_watchdog(checks=3)

        terminate.assert_called_once_with()


class StallTests(RecoveryTestCase):
    def test_stalls_when_no_frame_arrives_in_time(self):
        self.assertFalse(self.service.is_stalled())

        self.service._last_camera_activity_at -= timedelta(seconds=3)
        self.assertTrue(self.service.is_stalled())

        self.service._record_camera_activity(request=None)
        self.assertFalse(self.service.is_stalled())

    def test_stalls_when_a_capture_does_not_finish_in_time(self):
        self.service._mark_operation_started("capture")
        self.assertFalse(self.service.is_stalled())

        self.service._active_operation_started_at -= timedelta(seconds=3)
        self.assertTrue(self.service.is_stalled())

    def test_ignores_missing_frames_when_the_livestream_is_off(self):
        settings = replace(server.settings, disable_stream=True)
        service = server.CameraService(settings, mock.MagicMock())
        service.start()
        service._last_camera_activity_at -= timedelta(seconds=60)

        self.assertFalse(service.is_stalled())
        self.assertIsNone(service.get_snapshot().target_fps)
        self.assertTrue(service.recover("capture timed out"))

    def test_is_not_stalled_once_stopped(self):
        self.service.stop()

        self.assertFalse(self.service.is_stalled())
        self.assertFalse(self.service.has_failed())
        self.assertEqual(self.service.get_snapshot().state, "stopped")


class EndpointTests(RecoveryTestCase):
    def setUp(self):
        super().setUp()
        patcher = mock.patch.object(server, "camera_service", self.service)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.client = TestClient(server.app)

    def test_capture_returns_an_image(self):
        response = self.client.get("/capture")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["content-type"], "image/jpeg")
        self.assertEqual(response.content, b"jpeg")

    def test_captures_again_after_a_timeout_and_a_failed_recovery(self):
        FakePicamera2.capture_error = FuturesTimeoutError()
        self.fail_next_starts(1)
        timed_out = self.client.get("/capture")
        FakePicamera2.capture_error = None

        self.assertEqual(timed_out.status_code, 503)
        self.assertEqual(FakePicamera2.cancelled, 1)
        self.assertEqual(self.client.get("/capture").status_code, 500)
        health = self.client.get("/health").json()
        self.assertEqual(health["status"], "failed")
        self.assertFalse(health["camera"]["initialized"])
        self.assertEqual(health["recovery"]["consecutiveFailures"], 1)
        self.assertEqual(health["recovery"]["lastError"], "Device or resource busy")
        self.assertEqual(health["capture"]["lastError"], "Camera is not initialized")

        asyncio.run(server.recover_camera("the previous recovery failed"))

        self.assertEqual(self.client.get("/capture").content, b"jpeg")
        health = self.client.get("/health").json()
        self.assertEqual(health["status"], "healthy")
        self.assertEqual(health["recovery"]["attempts"], 2)
        self.assertEqual(health["recovery"]["consecutiveFailures"], 0)

    def test_ends_the_process_after_too_many_failed_recoveries(self):
        self.fail_next_starts(3)
        with mock.patch.object(server.os, "kill") as kill:
            for _ in range(2):
                asyncio.run(server.recover_camera("stalled"))
            kill.assert_not_called()
            asyncio.run(server.recover_camera("stalled"))

        kill.assert_called_once_with(os.getpid(), server.signal.SIGTERM)

    def test_streams_each_frame_until_the_camera_stops(self):
        async def read() -> bytes:
            stream = server.generate_mjpeg_stream()
            self.service.output.write(b"frame-1")
            parts = [await anext(stream) for _ in range(5)]
            self.service.output.write(b"frame-22")
            parts += [await anext(stream) for _ in range(5)]
            self.service.output.close_stream()
            return b"".join(parts + [part async for part in stream])

        self.assertEqual(
            asyncio.run(read()),
            b"--FRAME\r\nContent-Type: image/jpeg\r\nContent-Length: 7\r\n\r\nframe-1\r\n"
            b"--FRAME\r\nContent-Type: image/jpeg\r\nContent-Length: 8\r\n\r\nframe-22\r\n",
        )

    def test_has_no_livestream_when_it_is_disabled(self):
        with mock.patch.object(server, "settings", replace(server.settings, disable_stream=True)):
            self.assertEqual(self.client.get("/stream.mjpg").status_code, 404)

    def test_starts_the_camera_with_the_app_and_stops_it_after(self):
        self.service.stop()

        with self.client:
            self.assertEqual(self.client.get("/health").json()["status"], "healthy")

        self.assertEqual(self.service.get_health()["status"], "stopped")


class LatestFrameBufferTests(unittest.TestCase):
    def test_waits_for_a_frame_that_was_not_read_yet(self):
        buffer = server.LatestFrameBuffer()
        self.assertEqual(buffer.wait_for_next_frame(0, 0.01), (0, None, False))

        buffer.write(b"first")

        self.assertEqual(buffer.wait_for_next_frame(0, 0.01), (1, b"first", False))
        self.assertEqual(buffer.wait_for_next_frame(1, 0.01), (1, None, False))

    def test_ignores_frames_while_closed(self):
        buffer = server.LatestFrameBuffer()
        buffer.close_stream()
        self.assertEqual(buffer.write(b"late"), 0)
        self.assertEqual(buffer.wait_for_next_frame(0, 0.01), (0, None, True))

        buffer.open_stream()
        self.assertEqual(buffer.write(b"new"), 3)


class SettingsTests(unittest.TestCase):
    def test_reads_resolutions(self):
        self.assertEqual(server.parse_resolution(" 1280X960 "), (1280, 960))
        self.assertIsNone(server.parse_resolution(None))
        self.assertIsNone(server.parse_resolution(" "))
        for value in ("1280", "x960", "widexhigh", "0x960"):
            with self.subTest(value), self.assertRaises(argparse.ArgumentTypeError):
                server.parse_resolution(value)

    def test_reads_whole_numbers_within_limits(self):
        self.assertEqual(server.parse_positive_int("30", "fps", 1, 60), 30)
        for value in ("0", "61", "fast"):
            with self.subTest(value), self.assertRaises(argparse.ArgumentTypeError):
                server.parse_positive_int(value, "fps", 1, 60)

    def test_reads_switches(self):
        self.assertTrue(server.parse_bool(" Yes ", "disableStream"))
        self.assertFalse(server.parse_bool("off", "disableStream"))
        with self.assertRaises(argparse.ArgumentTypeError):
            server.parse_bool("maybe", "disableStream")


if __name__ == "__main__":
    unittest.main()
