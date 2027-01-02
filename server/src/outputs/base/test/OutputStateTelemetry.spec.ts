import { assert } from "chai";
import * as sinon from "sinon";
import winston from "winston";
import { SDBOutput } from "@sproot/common/database/SDBOutput";
import { ControlMode, IOutputBase } from "@sproot/common/outputs/IOutputBase";
import { SpanStatusCode, trace } from "@opentelemetry/api";
import type { IOutputsRepository } from "../../../database/repositories/outputs/IOutputsRepository";
import type { IOutputActionsRepository } from "../../../database/repositories/automations/actions/IOutputActionsRepository";
import { MemoryEventBus } from "../../../eventbus/MemoryEventBus";
import { OUTPUT_STATE_CHANGES_METRIC } from "../../../telemetry/Metrics";
import { AUTOMATION_OUTPUT_ACTION_SPAN, OUTPUT_STATE_CHANGE_SPAN } from "../../../telemetry/Spans";
import { AutomationsEvaluatedEvent } from "../../../eventbus/events/automations/AutomationsEvaluatedEvent";
import { InMemoryTelemetry } from "../../../telemetry/test/InMemoryTelemetry";
import { OutputBase } from "../OutputBase";
import { triggeredPayload } from "../../../test/stubs";

/** Sends each state to `sendAsync`, which the test sets. */
class TestOutput extends OutputBase {
  readonly sendAsync = sinon.stub<[number], Promise<void>>().resolves();
  participants: IOutputBase["triggeredBy"] = [];

  override get triggeredBy(): IOutputBase["triggeredBy"] {
    return this.participants;
  }

  constructor(
    logger: winston.Logger,
    outputsRepository = {
      updateLastOutputStateAsync: sinon.stub().resolves(),
    } as unknown as IOutputsRepository,
    outputActionsRepository = {} as IOutputActionsRepository,
  ) {
    super(
      { id: 3, model: "PCA9685", address: "0x40", pin: "1", isPwm: true } as SDBOutput,
      new MemoryEventBus(logger),
      outputsRepository,
      outputActionsRepository,
      5,
      5,
      5,
      logger,
    );
  }

  override async executeStateAsync(forceExecution = false): Promise<void> {
    await this.executeStateHelperAsync((value) => this.sendAsync(value), forceExecution);
  }
}

describe("OutputBase state change telemetry", () => {
  let telemetry: InMemoryTelemetry;
  let logger: { verbose: sinon.SinonStub; error: sinon.SinonStub };
  let output: TestOutput;

  beforeEach(async () => {
    telemetry = new InMemoryTelemetry();
    telemetry.register();
    logger = { verbose: sinon.stub(), error: sinon.stub() };
    output = new TestOutput(logger as unknown as winston.Logger);
    output.state.updateControlMode(ControlMode.manual);
    await output.setStateAsync({ controlMode: ControlMode.manual, value: 60, logTime: new Date() });
  });

  afterEach(async () => {
    sinon.restore();
    await telemetry.unregisterAsync();
  });

  function getStateChangesAsync() {
    return telemetry.getSumValuesAsync(OUTPUT_STATE_CHANGES_METRIC, "sproot.outcome");
  }

  it("counts a state sent to the output as a success", async () => {
    await output.executeStateAsync();

    const [point] = await telemetry.getDataPointsAsync(OUTPUT_STATE_CHANGES_METRIC);
    assert.deepEqual(point?.attributes, {
      "sproot.output.id": 3,
      "sproot.output.model": "PCA9685",
      "sproot.output.control_mode": "manual",
      "sproot.outcome": "success",
    });
    assert.equal(point?.value, 1);
  });

  it("counts a state the output rejects as a failure", async () => {
    output.sendAsync.rejects(new Error("I2C write failed"));

    await output.executeStateAsync();

    assert.deepEqual(await getStateChangesAsync(), { failure: 1 });
    assert.isTrue(logger.error.calledOnce);
  });

  it("counts nothing when the state has not changed", async () => {
    await output.executeStateAsync();
    await output.executeStateAsync();

    assert.deepEqual(await getStateChangesAsync(), { success: 1 });
    assert.equal(output.sendAsync.callCount, 1);
  });

  it("records a state change with no active span as the root span of its own trace", async () => {
    await output.executeStateAsync();

    const [span] = await telemetry.getFinishedSpansAsync(OUTPUT_STATE_CHANGE_SPAN);
    assert.isUndefined(span!.parentSpanContext);
    assert.deepEqual(span!.attributes, {
      "sproot.output.id": 3,
      "sproot.output.model": "PCA9685",
      "sproot.output.address": "0x40",
      "sproot.output.pin": "1",
      "sproot.output.control_mode": "manual",
      "sproot.output.value": 60,
    });
    assert.equal(span!.status.code, SpanStatusCode.UNSET);
  });

  it("records a state change made inside a span, such as a request, as its child", async () => {
    await trace.getTracer("test").startActiveSpan("request", async (request) => {
      await output.executeStateAsync();
      request.end();
    });

    const [request] = await telemetry.getFinishedSpansAsync("request");
    const [span] = await telemetry.getFinishedSpansAsync(OUTPUT_STATE_CHANGE_SPAN);
    assert.equal(span!.parentSpanContext?.spanId, request!.spanContext().spanId);
  });

  it("names the automations behind an automatic state change", async () => {
    output.participants = [
      { automationId: 4, automationName: "Heat" },
      { automationId: 9, automationName: "Fan" },
    ];
    output.state.updateControlMode(ControlMode.automatic);
    await output.setStateAsync({
      controlMode: ControlMode.automatic,
      value: 100,
      logTime: new Date(),
    });

    await output.executeStateAsync();

    const [span] = await telemetry.getFinishedSpansAsync(OUTPUT_STATE_CHANGE_SPAN);
    assert.equal(span!.attributes["sproot.output.control_mode"], "automatic");
    assert.deepEqual(span!.attributes["sproot.automation.ids"], [4, 9]);
  });

  it("leaves the automations off a manual state change", async () => {
    output.participants = [{ automationId: 4, automationName: "Heat" }];

    await output.executeStateAsync();

    const [span] = await telemetry.getFinishedSpansAsync(OUTPUT_STATE_CHANGE_SPAN);
    assert.notProperty(span!.attributes, "sproot.automation.ids");
  });

  it("marks the span failed when the output rejects the state, and logs inside it", async () => {
    output.sendAsync.rejects(new Error("I2C write failed"));
    let errorLogTraceId: string | undefined;
    logger.error.callsFake(() => {
      errorLogTraceId = trace.getActiveSpan()?.spanContext().traceId;
    });

    await output.executeStateAsync();

    const [span] = await telemetry.getFinishedSpansAsync(OUTPUT_STATE_CHANGE_SPAN);
    assert.equal(span!.status.code, SpanStatusCode.ERROR);
    assert.equal(span!.status.message, "I2C write failed");
    assert.equal(errorLogTraceId, span!.spanContext().traceId);
  });

  it("records no span when the state has not changed", async () => {
    await output.executeStateAsync();
    await output.executeStateAsync();

    assert.lengthOf(await telemetry.getFinishedSpansAsync(OUTPUT_STATE_CHANGE_SPAN), 1);
  });
});

/** An output whose automation actions come from the action manager it starts with. */
class AutomatedTestOutput extends TestOutput {
  constructor(logger: winston.Logger) {
    super(
      logger,
      {
        updateLastOutputStateAsync: sinon.stub().resolves(),
        getLastOutputStateAsync: sinon.stub().resolves([]),
        getBucketedOutputStatesAsync: sinon.stub().resolves([]),
        getOutputStatesAsync: sinon.stub().resolves([]),
      } as unknown as IOutputsRepository,
      {
        getActionsByOutputIdAsync: sinon
          .stub()
          .resolves([{ id: 1, automationId: 7, outputId: 3, value: 80, precedence: "Normal" }]),
      } as unknown as IOutputActionsRepository,
    );
  }

  startAsync(): Promise<this> {
    return this.initializeAsync();
  }
}

describe("OutputBase automation action telemetry", () => {
  let telemetry: InMemoryTelemetry;
  let output: AutomatedTestOutput;

  beforeEach(async () => {
    telemetry = new InMemoryTelemetry();
    telemetry.register();
    const logger = { verbose: sinon.stub(), error: sinon.stub(), debug: sinon.stub() };
    output = await new AutomatedTestOutput(logger as unknown as winston.Logger).startAsync();
  });

  afterEach(async () => {
    await output[Symbol.asyncDispose]();
    sinon.restore();
    await telemetry.unregisterAsync();
  });

  async function triggerAutomationAsync(): Promise<void> {
    await output.eventBus.publishAsync(
      new AutomationsEvaluatedEvent(
        triggeredPayload(
          new Map([
            [
              7,
              {
                automationId: 7,
                automationName: "Vent",
                operator: "or",
                conditions: { allOf: [], anyOf: [], oneOf: [] },
              },
            ],
          ]),
        ),
      ),
    );
    await new Promise((resolve) => setImmediate(resolve));
  }

  it("records an action the output executes as applied, with the state change inside it", async () => {
    await triggerAutomationAsync();

    const [action] = await telemetry.getFinishedSpansAsync(AUTOMATION_OUTPUT_ACTION_SPAN);
    const [stateChange] = await telemetry.getFinishedSpansAsync(OUTPUT_STATE_CHANGE_SPAN);
    assert.equal(action!.attributes["sproot.outcome"], "applied");
    assert.equal(stateChange!.parentSpanContext?.spanId, action!.spanContext().spanId);
    assert.deepEqual(output.sendAsync.args, [[80]]);
  });

  it("records an action on an output under manual control as blocked", async () => {
    output.state.updateControlMode(ControlMode.manual);

    await triggerAutomationAsync();

    const [action] = await telemetry.getFinishedSpansAsync(AUTOMATION_OUTPUT_ACTION_SPAN);
    assert.equal(action!.attributes["sproot.outcome"], "blocked");
    assert.equal(action!.attributes["sproot.automation.block_reason"], "manual_control");
    assert.isTrue(output.sendAsync.notCalled);
  });
});
