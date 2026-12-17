import { Attributes, context, metrics, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { Histogram, MeterProvider, MetricData, MetricReader } from "@opentelemetry/sdk-metrics";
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

  async getAllFinishedSpansAsync(): Promise<ReadableSpan[]> {
    await this.#tracerProvider.forceFlush();
    return this.#spanExporter.getFinishedSpans();
  }

  async getFinishedSpansAsync(name: string): Promise<ReadableSpan[]> {
    return (await this.getAllFinishedSpansAsync()).filter((span) => span.name === name);
  }

  async getMetricsAsync(): Promise<MetricData[]> {
    const { resourceMetrics, errors } = await this.#metricReader.collect();
    if (errors.length > 0) {
      throw errors[0];
    }
    return resourceMetrics.scopeMetrics.flatMap((scopeMetrics) => scopeMetrics.metrics);
  }

  /** The attributes and value of each data point of a metric; a histogram's value is its data. */
  async getDataPointsAsync<T = number>(
    metricName: string,
  ): Promise<{ attributes: Attributes; value: T }[]> {
    const metric = (await this.getMetricsAsync()).find(
      (candidate) => candidate.descriptor.name === metricName,
    );
    return (metric?.dataPoints ?? []).map((dataPoint) => ({
      attributes: dataPoint.attributes,
      value: dataPoint.value as T,
    }));
  }

  /** The attributes of each data point of a histogram, with how many values it has recorded. */
  async getHistogramCountsAsync(metricName: string): Promise<Record<string, unknown>[]> {
    const points = await this.getDataPointsAsync<Histogram>(metricName);
    return points.map((point) => ({ ...point.attributes, count: point.value.count }));
  }

  /** The current value of each data point of a sum metric, keyed by the value of `attribute`. */
  async getSumValuesAsync(metricName: string, attribute: string): Promise<Record<string, number>> {
    const values: Record<string, number> = {};
    for (const dataPoint of await this.getDataPointsAsync(metricName)) {
      values[String(dataPoint.attributes[attribute])] = dataPoint.value;
    }
    return values;
  }
}
