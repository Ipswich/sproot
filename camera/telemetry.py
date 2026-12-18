"""OpenTelemetry tracing for the camera service, on only when an OTLP endpoint is set."""

import os
from typing import Optional

from fastapi import FastAPI
from opentelemetry import trace
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
from opentelemetry.sdk.resources import (
    SERVICE_NAME,
    OTELResourceDetector,
    Resource,
)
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


def create_resource() -> Resource:
    """The service name and environment, unless `OTEL_SERVICE_NAME` or
    `OTEL_RESOURCE_ATTRIBUTES` set them."""
    defaults = {SERVICE_NAME: DEFAULT_SERVICE_NAME}
    environment_name = os.environ.get("NODE_ENV", "").strip()
    if environment_name:
        defaults[DEPLOYMENT_ENVIRONMENT_NAME] = environment_name
    from_environment = OTELResourceDetector().detect().attributes
    return Resource.create(
        {key: value for key, value in defaults.items() if key not in from_environment}
    )


def create_tracer_provider(span_exporter: SpanExporter) -> TracerProvider:
    """Traces only requests that arrive in a sampled trace, unless `OTEL_TRACES_SAMPLER` is set."""
    sampler = (
        None if os.environ.get("OTEL_TRACES_SAMPLER", "").strip() else ParentBased(ALWAYS_OFF)
    )
    provider = TracerProvider(resource=create_resource(), sampler=sampler)
    provider.add_span_processor(BatchSpanProcessor(span_exporter))
    return provider


def instrument_app(app: FastAPI, provider: TracerProvider) -> None:
    """Records a span per request, except for the livestream, without the per-message ASGI spans."""
    FastAPIInstrumentor.instrument_app(
        app,
        tracer_provider=provider,
        excluded_urls=UNTRACED_URLS,
        exclude_spans=["receive", "send"],
    )


def start_telemetry(app: FastAPI) -> Optional[TracerProvider]:
    """Sends traces to the OTLP endpoint when telemetry is enabled. Call before the app starts."""
    if not is_telemetry_enabled():
        return None
    provider = create_tracer_provider(OTLPSpanExporter())
    trace.set_tracer_provider(provider)
    instrument_app(app, provider)
    return provider
