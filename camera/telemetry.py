"""OpenTelemetry traces, metrics and logs for the camera service, on only when an OTLP endpoint is set."""

import logging
import os
import socket
from dataclasses import dataclass
from typing import Optional

from fastapi import FastAPI
from opentelemetry import metrics, trace
from opentelemetry.exporter.otlp.proto.http.log_exporter import OTLPLogExporter
from opentelemetry.exporter.otlp.proto.http.metric_exporter import OTLPMetricExporter
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
from opentelemetry.sdk.resources import (
    SERVICE_INSTANCE_ID,
    SERVICE_NAME,
    SERVICE_VERSION,
    OTELResourceDetector,
    Resource,
)
from opentelemetry.instrumentation.logging.handler import LoggingHandler
from opentelemetry.sdk.logs import LoggerProvider
from opentelemetry.sdk.logs.export import BatchLogRecordProcessor, LogRecordExporter
from opentelemetry.metrics import NoOpMeterProvider
from opentelemetry.sdk.metrics import MeterProvider
from opentelemetry.sdk.metrics.export import MetricReader, PeriodicExportingMetricReader
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor, SpanExporter
from opentelemetry.sdk.trace.sampling import ALWAYS_OFF, ParentBased

DEFAULT_SERVICE_NAME = "sproot-camera"
TRACER_NAME = "sproot-camera"
DEPLOYMENT_ENVIRONMENT_NAME = "deployment.environment.name"
UNTRACED_URLS = r"/stream\.mjpg$"


def is_telemetry_enabled() -> bool:
    if os.environ.get("OTEL_SDK_DISABLED", "").strip().lower() == "true":
        return False
    return bool(os.environ.get("OTEL_EXPORTER_OTLP_ENDPOINT", "").strip())


def create_instance_id(port: int) -> str:
    """Tells cameras apart, and stays the same when one restarts."""
    return f"{socket.gethostname()}:{port}"


def create_resource(instance_id: str) -> Resource:
    """The service name, instance, version and environment, unless `OTEL_SERVICE_NAME` or
    `OTEL_RESOURCE_ATTRIBUTES` set them. `SPROOT_VERSION` is baked into release images."""
    defaults = {SERVICE_NAME: DEFAULT_SERVICE_NAME, SERVICE_INSTANCE_ID: instance_id}
    environment_name = os.environ.get("NODE_ENV", "").strip()
    if environment_name:
        defaults[DEPLOYMENT_ENVIRONMENT_NAME] = environment_name
    version = os.environ.get("SPROOT_VERSION", "").strip()
    if version:
        defaults[SERVICE_VERSION] = version
    from_environment = OTELResourceDetector().detect().attributes
    return Resource.create(
        {key: value for key, value in defaults.items() if key not in from_environment}
    )


def create_tracer_provider(span_exporter: SpanExporter, resource: Resource) -> TracerProvider:
    """Traces only requests that arrive in a sampled trace, unless `OTEL_TRACES_SAMPLER` is set."""
    sampler = (
        None if os.environ.get("OTEL_TRACES_SAMPLER", "").strip() else ParentBased(ALWAYS_OFF)
    )
    provider = TracerProvider(resource=resource, sampler=sampler)
    provider.add_span_processor(BatchSpanProcessor(span_exporter))
    return provider


def create_logger_provider(log_exporter: LogRecordExporter, resource: Resource) -> LoggerProvider:
    provider = LoggerProvider(resource=resource)
    provider.add_log_record_processor(BatchLogRecordProcessor(log_exporter))
    return provider


def create_meter_provider(reader: MetricReader, resource: Resource) -> MeterProvider:
    return MeterProvider(metric_readers=[reader], resource=resource)


def instrument_app(app: FastAPI, provider: TracerProvider) -> None:
    """Records a span per request, except for the livestream, without the per-message ASGI spans or
    the instrumentation's own request metrics."""
    FastAPIInstrumentor.instrument_app(
        app,
        tracer_provider=provider,
        meter_provider=NoOpMeterProvider(),
        excluded_urls=UNTRACED_URLS,
        exclude_spans=["receive", "send"],
    )


@dataclass
class Telemetry:
    tracer_provider: TracerProvider
    logger_provider: LoggerProvider
    meter_provider: MeterProvider

    def create_logging_handler(self) -> logging.Handler:
        """A handler that sends log records, with the active trace context, to the OTLP endpoint."""
        return LoggingHandler(logger_provider=self.logger_provider)

    def shutdown(self) -> None:
        self.tracer_provider.shutdown()
        self.logger_provider.shutdown()
        self.meter_provider.shutdown()


def start_telemetry(app: FastAPI, instance_id: str) -> Optional[Telemetry]:
    """Sends traces and metrics, and logs once a handler is attached, to the OTLP endpoint when
    telemetry is enabled. Call before the app starts."""
    if not is_telemetry_enabled():
        return None
    resource = create_resource(instance_id)
    tracer_provider = create_tracer_provider(OTLPSpanExporter(), resource)
    trace.set_tracer_provider(tracer_provider)
    instrument_app(app, tracer_provider)
    meter_provider = create_meter_provider(
        PeriodicExportingMetricReader(OTLPMetricExporter()), resource
    )
    metrics.set_meter_provider(meter_provider)
    return Telemetry(
        tracer_provider, create_logger_provider(OTLPLogExporter(), resource), meter_provider
    )
