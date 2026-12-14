import { context, metrics, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { MeterProvider, MetricReader } from "@opentelemetry/sdk-metrics";
import {
  InMemorySpanExporter,
  ReadableSpan,
  SimpleSpanProcessor,
  TracerProvider,
} from "@opentelemetry/sdk-trace";

class CollectOnDemandMetricReader extends MetricReader {
  protected async onShutdown(): Promise<void> {}
  protected async onForceFlush(): Promise<void> {}
}

/** Global tracer and meter providers that keep spans and metrics in memory for tests to read. */
export class InMemoryTelemetry {
  readonly #spanExporter = new InMemorySpanExporter();
  readonly #tracerProvider = new TracerProvider({
    spanProcessors: [new SimpleSpanProcessor({ exporter: this.#spanExporter })],
  });
  readonly #metricReader = new CollectOnDemandMetricReader();
  readonly #meterProvider = new MeterProvider({ readers: [this.#metricReader] });
  readonly #contextManager = new AsyncLocalStorageContextManager();

  register(): void {
    context.setGlobalContextManager(this.#contextManager.enable());
    trace.setGlobalTracerProvider(this.#tracerProvider);
    metrics.setGlobalMeterProvider(this.#meterProvider);
  }

  async unregisterAsync(): Promise<void> {
    trace.disable();
    metrics.disable();
    context.disable();
    await this.#tracerProvider.shutdown();
    await this.#meterProvider.shutdown();
  }

  async getFinishedSpansAsync(name: string): Promise<ReadableSpan[]> {
    await this.#tracerProvider.forceFlush();
    return this.#spanExporter.getFinishedSpans().filter((span) => span.name === name);
  }

  /** The current value of each data point of a sum metric, keyed by the value of `attribute`. */
  async getSumValuesAsync(metricName: string, attribute: string): Promise<Record<string, number>> {
    const { resourceMetrics } = await this.#metricReader.collect();
    const values: Record<string, number> = {};
    for (const scopeMetrics of resourceMetrics.scopeMetrics) {
      for (const metric of scopeMetrics.metrics) {
        if (metric.descriptor.name !== metricName) continue;
        for (const dataPoint of metric.dataPoints) {
          values[String(dataPoint.attributes[attribute])] = dataPoint.value as number;
        }
      }
    }
    return values;
  }
}
