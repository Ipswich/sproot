import logging
import os
import unittest
from unittest import mock

from fastapi import FastAPI
from fastapi.testclient import TestClient
from opentelemetry.sdk.resources import SERVICE_INSTANCE_ID, SERVICE_NAME, SERVICE_VERSION
from opentelemetry.sdk.logs.export import InMemoryLogRecordExporter
from opentelemetry.sdk.metrics.export import InMemoryMetricReader
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
from opentelemetry.trace import SpanKind

import telemetry

INSTANCE_ID = "greenhouse-pi:3002"
TRACE_ID = "4bf92f3577b34da6a3ce929d0e0e4736"
PARENT_SPAN_ID = "00f067aa0ba902b7"
SAMPLED_TRACEPARENT = f"00-{TRACE_ID}-{PARENT_SPAN_ID}-01"
UNSAMPLED_TRACEPARENT = f"00-{TRACE_ID}-{PARENT_SPAN_ID}-00"


def clean_environment(**values: str) -> mock._patch:
    """Replaces the environment, so variables set where the tests run do not leak in."""
    return mock.patch.dict(os.environ, values, clear=True)


class IsTelemetryEnabledTests(unittest.TestCase):
    def test_enabled_when_an_endpoint_is_set(self):
        with clean_environment(OTEL_EXPORTER_OTLP_ENDPOINT="http://collector.invalid:4318"):
            self.assertTrue(telemetry.is_telemetry_enabled())

    def test_disabled_without_an_endpoint(self):
        with clean_environment():
            self.assertFalse(telemetry.is_telemetry_enabled())
        with clean_environment(OTEL_EXPORTER_OTLP_ENDPOINT="  "):
            self.assertFalse(telemetry.is_telemetry_enabled())

    def test_disabled_by_otel_sdk_disabled(self):
        with clean_environment(
            OTEL_EXPORTER_OTLP_ENDPOINT="http://collector.invalid:4318",
            OTEL_SDK_DISABLED="TRUE",
        ):
            self.assertFalse(telemetry.is_telemetry_enabled())


class CreateResourceTests(unittest.TestCase):
    def test_names_the_camera_service(self):
        with clean_environment():
            attributes = telemetry.create_resource(INSTANCE_ID).attributes
        self.assertEqual(attributes[SERVICE_NAME], telemetry.DEFAULT_SERVICE_NAME)
        self.assertEqual(attributes[SERVICE_INSTANCE_ID], INSTANCE_ID)
        self.assertNotIn(telemetry.DEPLOYMENT_ENVIRONMENT_NAME, attributes)
        self.assertNotIn(SERVICE_VERSION, attributes)

    def test_takes_the_version_from_sproot_version(self):
        with clean_environment(SPROOT_VERSION="0.5.0"):
            attributes = telemetry.create_resource(INSTANCE_ID).attributes
        self.assertEqual(attributes[SERVICE_VERSION], "0.5.0")

    def test_takes_the_environment_name_from_node_env(self):
        with clean_environment(NODE_ENV="production"):
            attributes = telemetry.create_resource(INSTANCE_ID).attributes
        self.assertEqual(attributes[telemetry.DEPLOYMENT_ENVIRONMENT_NAME], "production")

    def test_otel_variables_override_the_defaults(self):
        with clean_environment(
            NODE_ENV="production",
            OTEL_SERVICE_NAME="greenhouse-camera",
            OTEL_RESOURCE_ATTRIBUTES="deployment.environment.name=staging,service.instance.id=Tent",
        ):
            attributes = telemetry.create_resource(INSTANCE_ID).attributes
        self.assertEqual(attributes[SERVICE_NAME], "greenhouse-camera")
        self.assertEqual(attributes[SERVICE_INSTANCE_ID], "Tent")
        self.assertEqual(attributes[telemetry.DEPLOYMENT_ENVIRONMENT_NAME], "staging")

    def test_instance_id_is_the_host_and_port(self):
        with mock.patch("socket.gethostname", return_value="greenhouse-pi"):
            self.assertEqual(telemetry.create_instance_id(3003), "greenhouse-pi:3003")


class StartTelemetryTests(unittest.TestCase):
    def test_does_nothing_when_disabled(self):
        app = FastAPI()
        with clean_environment():
            self.assertIsNone(telemetry.start_telemetry(app, INSTANCE_ID))
        self.assertEqual(app.user_middleware, [])


    def test_starts_traces_metrics_and_logs_when_enabled(self):
        app = FastAPI()
        with clean_environment(OTEL_EXPORTER_OTLP_ENDPOINT="http://collector.invalid:4318"):
            started = telemetry.start_telemetry(app, INSTANCE_ID)
        self.assertIsNotNone(started)
        self.addCleanup(started.shutdown)
        self.assertIsInstance(started.create_logging_handler(), logging.Handler)


class LoggingHandlerTests(unittest.TestCase):
    def test_sends_log_records_with_the_active_trace(self):
        with clean_environment(SPROOT_VERSION="0.5.0"):
            resource = telemetry.create_resource(INSTANCE_ID)
            log_exporter = InMemoryLogRecordExporter()
            started = telemetry.Telemetry(
                TracerProvider(),
                telemetry.create_logger_provider(log_exporter, resource),
                telemetry.create_meter_provider(InMemoryMetricReader(), resource),
            )
        self.addCleanup(started.shutdown)
        span_exporter = InMemorySpanExporter()
        started.tracer_provider.add_span_processor(SimpleSpanProcessor(span_exporter))
        logger = logging.getLogger("camera-test")
        logger.propagate = False
        logger.setLevel(logging.INFO)
        handler = started.create_logging_handler()
        logger.addHandler(handler)
        self.addCleanup(logger.removeHandler, handler)

        with started.tracer_provider.get_tracer("test").start_as_current_span("capture") as span:
            logger.warning("Frame timed out")
            trace_id = span.get_span_context().trace_id
        started.logger_provider.force_flush()

        [record] = [log.log_record for log in log_exporter.get_finished_logs()]
        self.assertEqual(record.body, "Frame timed out")
        self.assertEqual(record.trace_id, trace_id)
        resource = log_exporter.get_finished_logs()[0].resource.attributes
        self.assertEqual(resource[SERVICE_NAME], telemetry.DEFAULT_SERVICE_NAME)
        self.assertEqual(resource[SERVICE_VERSION], "0.5.0")


class InstrumentedAppTests(unittest.TestCase):
    def create_client(self, **environment: str) -> TestClient:
        app = FastAPI()

        @app.get("/capture")
        async def capture():
            return {"captured": True}

        @app.get("/stream.mjpg")
        async def stream():
            return {"streaming": True}

        self.exporter = InMemorySpanExporter()
        with clean_environment(**environment):
            self.provider = telemetry.create_tracer_provider(
                self.exporter, telemetry.create_resource(INSTANCE_ID)
            )
        telemetry.instrument_app(app, self.provider)
        self.addCleanup(self.provider.shutdown)
        return TestClient(app)

    def finished_spans(self):
        self.provider.force_flush()
        return self.exporter.get_finished_spans()

    def test_joins_the_callers_trace(self):
        client = self.create_client()

        response = client.get("/capture", headers={"traceparent": SAMPLED_TRACEPARENT})

        self.assertEqual(response.status_code, 200)
        spans = self.finished_spans()
        self.assertEqual(len(spans), 1)
        span = spans[0]
        self.assertEqual(span.name, "GET /capture")
        self.assertEqual(span.kind, SpanKind.SERVER)
        self.assertEqual(format(span.context.trace_id, "032x"), TRACE_ID)
        self.assertEqual(format(span.parent.span_id, "016x"), PARENT_SPAN_ID)

    def test_starts_no_trace_of_its_own(self):
        client = self.create_client()

        client.get("/capture")

        self.assertEqual(self.finished_spans(), ())

    def test_does_not_record_a_trace_the_caller_did_not_sample(self):
        client = self.create_client()

        client.get("/capture", headers={"traceparent": UNSAMPLED_TRACEPARENT})

        self.assertEqual(self.finished_spans(), ())

    def test_otel_traces_sampler_replaces_the_default_sampler(self):
        client = self.create_client(OTEL_TRACES_SAMPLER="always_on")

        client.get("/capture")

        self.assertEqual([span.name for span in self.finished_spans()], ["GET /capture"])

    def test_does_not_trace_the_livestream(self):
        client = self.create_client()

        client.get("/stream.mjpg", headers={"traceparent": SAMPLED_TRACEPARENT})

        self.assertEqual(self.finished_spans(), ())


if __name__ == "__main__":
    unittest.main()
