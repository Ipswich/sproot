import tempfile
import time
import unittest

from opentelemetry.sdk.metrics import MeterProvider
from opentelemetry.sdk.metrics.export import InMemoryMetricReader

import camera_metrics
from camera_metrics import CameraMetrics, CameraSnapshot


class CaptureTimedOut(RuntimeError):
    pass


class MetricsTestCase(unittest.TestCase):
    def setUp(self):
        self.reader = InMemoryMetricReader()
        self.provider = MeterProvider(metric_readers=[self.reader])
        self.addCleanup(self.provider.shutdown)
        self.meter = self.provider.get_meter("test")

    def points(self, name: str) -> list:
        data = self.reader.get_metrics_data()
        if data is None:
            return []
        return [
            point
            for resource in data.resource_metrics
            for scope in resource.scope_metrics
            for metric in scope.metrics
            if metric.name == name
            for point in metric.data.data_points
        ]

    def values(self, name: str, attribute: str) -> dict:
        return {point.attributes[attribute]: point.value for point in self.points(name)}


class CameraMetricsTests(MetricsTestCase):
    def setUp(self):
        super().setUp()
        self.metrics = CameraMetrics(self.meter)

    def test_times_captures_by_outcome(self):
        with self.metrics.time_capture(CaptureTimedOut):
            time.sleep(0.01)
        with self.assertRaises(CaptureTimedOut):
            with self.metrics.time_capture(CaptureTimedOut):
                raise CaptureTimedOut("no frame")
        with self.assertRaises(ValueError):
            with self.metrics.time_capture(CaptureTimedOut):
                raise ValueError("camera is gone")

        points = {
            point.attributes["sproot.outcome"]: point
            for point in self.points("sproot.camera.capture.duration")
        }
        self.assertEqual(
            {outcome: point.count for outcome, point in points.items()},
            {"success": 1, "timeout": 1, "failure": 1},
        )
        self.assertGreaterEqual(points["success"].sum, 0.01)
        self.assertEqual(
            points["success"].explicit_bounds, camera_metrics.CAPTURE_BUCKETS_SECONDS
        )

    def test_counts_recoveries_by_outcome(self):
        self.metrics.record_recovery(succeeded=False)
        self.metrics.record_recovery(succeeded=False)
        self.metrics.record_recovery(succeeded=True)

        self.assertEqual(
            self.values("sproot.camera.recoveries", "sproot.outcome"),
            {"failure": 2, "success": 1},
        )

    def test_counts_open_stream_connections(self):
        with self.metrics.track_stream_connection():
            with self.assertRaises(RuntimeError):
                with self.metrics.track_stream_connection():
                    [point] = self.points("sproot.camera.stream.connections")
                    self.assertEqual(point.value, 2)
                    raise RuntimeError("connection lost")
            [point] = self.points("sproot.camera.stream.connections")
            self.assertEqual(point.value, 1)

    def test_adds_up_the_data_sent(self):
        self.metrics.record_frame_sent(1000)
        self.metrics.record_frame_sent(500)

        [point] = self.points("sproot.camera.stream.sent")
        self.assertEqual(point.value, 1500)


class ObserveCameraTests(MetricsTestCase):
    def observe(self, **changes) -> None:
        snapshot = {"state": "healthy", "frame_count": 90, "last_frame_bytes": 4096, "target_fps": 30}
        camera_metrics.observe_camera(self.meter, lambda: CameraSnapshot(**{**snapshot, **changes}))

    def test_reports_every_state_with_1_for_the_current_one(self):
        self.observe(state="recovering")

        self.assertEqual(
            self.values("sproot.camera.state", "sproot.camera.state"),
            {"starting": 0, "healthy": 0, "recovering": 1, "failed": 0, "stopped": 0},
        )

    def test_reports_frames(self):
        self.observe()

        for name, value in {
            "sproot.camera.frames": 90,
            "sproot.camera.frame.size": 4096,
            "sproot.camera.frame.target_rate": 30,
        }.items():
            [point] = self.points(name)
            self.assertEqual(point.value, value, name)

    def test_reports_no_target_rate_when_the_livestream_is_off(self):
        self.observe(target_fps=None)

        self.assertEqual(self.points("sproot.camera.frame.target_rate"), [])


class ObserveProcessTests(MetricsTestCase):
    def test_reports_cpu_time_that_grows(self):
        camera_metrics.observe_process(self.meter)
        before = sum(self.values("process.cpu.time", "process.cpu.state").values())
        deadline = time.process_time() + 0.05
        while time.process_time() < deadline:
            pass

        after = self.values("process.cpu.time", "process.cpu.state")

        self.assertEqual(set(after), {"user", "system"})
        self.assertGreater(sum(after.values()), before)

    def test_reads_resident_memory(self):
        with tempfile.NamedTemporaryFile("w", suffix=".status") as status:
            status.write("Name:\tpython\nVmPeak:\t  900 kB\nVmRSS:\t  512 kB\n")
            status.flush()
            self.assertEqual(camera_metrics.read_resident_bytes(status.name), 512 * 1024)

    def test_has_no_memory_without_proc(self):
        self.assertIsNone(camera_metrics.read_resident_bytes("/no/such/file"))


if __name__ == "__main__":
    unittest.main()
