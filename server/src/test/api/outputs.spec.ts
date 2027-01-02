import { assert } from "chai";
import request from "supertest";
import sinon from "sinon";
import { EventEmitter } from "events";
import {
  flushAsync,
  validateMiddlewareValues,
  waitForOutputAsync,
  waitForOutputDataAsync,
} from "../utils";
import { app, server, tplinkClient } from "../setup";
import { DI_KEYS } from "../../utils/DependencyInjectionConstants";
import { ISprootDB } from "../../database/ISprootDB";
import { AutomationsEvaluatedEvent } from "../../eventbus/events/automations/AutomationsEvaluatedEvent";
import { OutputList } from "../../outputs/list/OutputList";
import { triggeredPayload } from "../stubs";
import { Knex } from "knex";
import { Plug } from "tplink-smarthome-api";
import { Device as SimulatedDevice } from "tplink-smarthome-simulator";
import { refreshContinuousAggregateAsync } from "../../database/ContinuousAggregateUtilities";

describe("API Tests", function () {
  this.timeout(5000);

  describe("Output Routes", async () => {
    const outputKeys = [
      "id",
      "model",
      "subcontrollerId",
      "address",
      "name",
      "pin",
      "deviceZoneId",
      "parentOutputId",
      "isPwm",
      "isInvertedPwm",
      "color",
      "state",
      "automationTimeout",
      "failsafeValue",
      "actionWarnings",
      "activeConflict",
      "triggeredBy",
      "power",
    ];
    const stateKeys = ["controlMode", "logTime", "value"];
    describe("Outputs", async () => {
      describe("GET", async () => {
        it("should return 200 and all outputs", async () => {
          const response = await request(server).get("/api/v2/outputs").expect(200);
          const content = response.body["content"];

          validateMiddlewareValues(response);
          assert.lengthOf(content.data, 2);
          assert.containsAllKeys(content.data[0], outputKeys);
          assert.hasAllKeys(content.data[0].state, ["automatic", "controlMode", "manual"]);
          assert.containsAllKeys(content.data[0].state.automatic, stateKeys);
          assert.containsAllKeys(content.data[0].state.manual, stateKeys);
          assert.containsAllKeys(content.data[1], outputKeys);
          assert.hasAllKeys(content.data[1].state, ["automatic", "controlMode", "manual"]);
          assert.containsAllKeys(content.data[1].state.automatic, stateKeys);
          assert.containsAllKeys(content.data[1].state.manual, stateKeys);
        });

        it("should return 200 and a single output", async () => {
          const response = await request(server).get("/api/v2/outputs/1").expect(200);
          const content = response.body["content"];

          validateMiddlewareValues(response);
          assert.lengthOf(content.data, 1);
          assert.containsAllKeys(content.data[0], outputKeys);
          assert.hasAllKeys(content.data[0].state, ["automatic", "controlMode", "manual"]);
          assert.containsAllKeys(content.data[0].state.automatic, stateKeys);
          assert.containsAllKeys(content.data[0].state.manual, stateKeys);
        });

        it("should include precedence warnings when multiple automations control the same output at the same precedence", async () => {
          let createdActionId: number | undefined;

          try {
            const createResponse = await request(server)
              .post("/api/v2/output-actions")
              .send({
                automationId: 2,
                outputId: 1,
                value: 100,
                precedence: "High",
              })
              .expect(201);

            validateMiddlewareValues(createResponse);
            createdActionId = createResponse.body["content"].data.id;

            const output = await waitForOutputAsync(
              1,
              (candidate) =>
                Array.isArray(candidate.actionWarnings) && candidate.actionWarnings.length === 1,
            );

            assert.deepEqual(output.actionWarnings, [
              {
                precedence: "High",
                actions: [
                  { automationId: 1, automationName: "Automation #1" },
                  { automationId: 2, automationName: "Automation #2" },
                ],
              },
            ]);
            assert.isNull(output.activeConflict);
          } finally {
            if (createdActionId !== undefined) {
              await request(server).delete(`/api/v2/output-actions/${createdActionId}`).expect(200);
              await waitForOutputAsync(
                1,
                (candidate) =>
                  Array.isArray(candidate.actionWarnings) && candidate.actionWarnings.length === 0,
              );
            }
          }
        });

        it("should include an active conflict when the highest-precedence triggered actions disagree", async () => {
          const eventBus = app.get(DI_KEYS.EventBus);
          const outputList = app.get(DI_KEYS.OutputList) as OutputList;

          let createdActionId: number | undefined;

          try {
            const timeoutUpdateResponse = await request(server)
              .patch("/api/v2/outputs/1")
              .send({ automationTimeout: 0 })
              .expect(200);

            validateMiddlewareValues(timeoutUpdateResponse);

            const createResponse = await request(server)
              .post("/api/v2/output-actions")
              .send({
                automationId: 2,
                outputId: 1,
                value: 100,
                precedence: "High",
              })
              .expect(201);

            validateMiddlewareValues(createResponse);
            createdActionId = createResponse.body["content"].data.id;

            const warningOutput = await waitForOutputAsync(
              1,
              (candidate) =>
                Array.isArray(candidate.actionWarnings) && candidate.actionWarnings.length === 1,
            );
            assert.lengthOf(warningOutput.actionWarnings, 1);

            await eventBus.publishAsync(
              new AutomationsEvaluatedEvent(
                triggeredPayload(
                  new Map([
                    [
                      1,
                      {
                        automationId: 1,
                        automationName: "Automation #1",
                        operator: "or",
                        conditions: { allOf: [], anyOf: [], oneOf: [] },
                      },
                    ],
                    [
                      2,
                      {
                        automationId: 2,
                        automationName: "Automation #2",
                        operator: "or",
                        conditions: { allOf: [], anyOf: [], oneOf: [] },
                      },
                    ],
                  ]),
                ),
              ),
            );
            await flushAsync();

            await waitForOutputDataAsync(
              outputList,
              1,
              (candidate) => candidate.activeConflict !== null,
            );

            const response = await request(server).get("/api/v2/outputs/1").expect(200);
            validateMiddlewareValues(response);
            const output = response.body["content"].data[0];

            assert.deepEqual(output.activeConflict, {
              precedence: "High",
              actions: [
                { automationId: 1, automationName: "Automation #1", value: 0 },
                { automationId: 2, automationName: "Automation #2", value: 100 },
              ],
            });
          } finally {
            if (createdActionId !== undefined) {
              await request(server).delete(`/api/v2/output-actions/${createdActionId}`).expect(200);
              const cleanupOutput = await waitForOutputAsync(
                1,
                (candidate) =>
                  Array.isArray(candidate.actionWarnings) &&
                  candidate.actionWarnings.length === 0 &&
                  candidate.activeConflict === null,
              );
              assert.isNull(cleanupOutput.activeConflict);
            }

            const timeoutResetResponse = await request(server)
              .patch("/api/v2/outputs/1")
              .send({ automationTimeout: 1 })
              .expect(200);

            validateMiddlewareValues(timeoutResetResponse);
          }
        });

        it("should include triggered automations for outputs with active automation actions", async () => {
          const eventBus = app.get(DI_KEYS.EventBus);
          const outputList = app.get(DI_KEYS.OutputList) as OutputList;
          try {
            const timeoutUpdateResponse = await request(server)
              .patch("/api/v2/outputs/1")
              .send({ automationTimeout: 0 })
              .expect(200);

            validateMiddlewareValues(timeoutUpdateResponse);

            await eventBus.publishAsync(
              new AutomationsEvaluatedEvent(
                triggeredPayload(
                  new Map([
                    [
                      1,
                      {
                        automationId: 1,
                        automationName: "Automation #1",
                        operator: "or",
                        conditions: { allOf: [], anyOf: [], oneOf: [] },
                      },
                    ],
                  ]),
                ),
              ),
            );
            await flushAsync();

            await waitForOutputDataAsync(
              outputList,
              1,
              (candidate) =>
                Array.isArray(candidate.triggeredBy) && candidate.triggeredBy.length === 1,
            );

            const response = await request(server).get("/api/v2/outputs/1").expect(200);
            validateMiddlewareValues(response);
            const output = response.body["content"].data[0];

            assert.deepEqual(output.triggeredBy, [
              {
                automationId: 1,
                automationName: "Automation #1",
              },
            ]);
          } finally {
            const timeoutResetResponse = await request(server)
              .patch("/api/v2/outputs/1")
              .send({ automationTimeout: 1 })
              .expect(200);

            validateMiddlewareValues(timeoutResetResponse);
          }
        });
      });
      describe("GET data with a custom downsample", async () => {
        const getDataAsync = (downsample: string) =>
          request(server)
            .get("/api/v2/outputs/1/data")
            .query({
              "timeRange.start": new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
              "timeRange.end": new Date().toISOString(),
              downsample,
            });

        for (const downsample of ["1m", "15 minutes", "4 hours", "1 month"]) {
          it(`should return 200 for "${downsample}"`, async () => {
            const response = await getDataAsync(downsample).expect(200);
            validateMiddlewareValues(response);
            assert.isAbove(response.body["content"].xAxis.values.length, 0);
          });
        }

        for (const downsample of [
          `1m', "logTime") AS bucket, (SELECT 1) --`,
          "nope",
          "   ",
          "0 minutes",
          "-5 minutes",
          "1 month 1 day",
          "constructor",
        ]) {
          it(`should return 400 for "${downsample}"`, async () => {
            const response = await getDataAsync(downsample).expect(400);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"].details, [
              "downsample must be a valid, positive interval",
            ]);
          });
        }
      });

      describe("Create, Update, Delete", async () => {
        let createdOutputId: number;

        describe("POST", async () => {
          it("should return 201", async () => {
            assert.lengthOf(Object.keys(app.get("outputList").outputs), 2);
            const response = await request(server)
              .post("/api/v2/outputs")
              .send({
                model: "PCA9685",
                address: "0x40",
                name: "Test Output",
                pin: "0",
                isPwm: true,
                isInvertedPwm: false,
                color: "#82c91e",
                automationTimeout: 1,
                deviceZoneId: "1",
              })
              .expect(201);
            validateMiddlewareValues(response);
            createdOutputId = response.body["content"].data.id;
            assert.lengthOf(Object.keys(app.get("outputList").outputs), 3);
            assert.strictEqual(app.get("outputList").outputs[createdOutputId].deviceZoneId, 1);
            assert.strictEqual(app.get("outputList").outputs[createdOutputId].failsafeValue, 0);
          });

          it("should store a failsafe value of null (hold) on create", async () => {
            const response = await request(server)
              .post("/api/v2/outputs")
              .send({
                model: "PCA9685",
                address: "0x40",
                name: "Hold Failsafe Output",
                pin: "2",
                isPwm: true,
                isInvertedPwm: false,
                color: "#82c91e",
                automationTimeout: 1,
                failsafeValue: null,
              })
              .expect(201);
            const holdOutputId = response.body["content"].data.id;
            try {
              const getResponse = await request(server)
                .get(`/api/v2/outputs/${holdOutputId}`)
                .expect(200);
              assert.isNull(getResponse.body["content"].data[0].failsafeValue);
              const rows = await app.get(DI_KEYS.SprootDB).outputs.getByIdAsync(holdOutputId);
              assert.isNull(rows[0].failsafeValue);
            } finally {
              await request(server).delete(`/api/v2/outputs/${holdOutputId}`).expect(200);
            }
          });

          it("should return 400 for an invalid failsafe value", async () => {
            const response = await request(server)
              .post("/api/v2/outputs")
              .send({
                model: "PCA9685",
                address: "0x40",
                name: "Bad Failsafe Output",
                pin: "1",
                isPwm: true,
                isInvertedPwm: false,
                color: "#82c91e",
                automationTimeout: 1,
                failsafeValue: 101,
              })
              .expect(400);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"]["details"], [
              "failsafeValue must be at most 100",
            ]);
            assert.lengthOf(Object.keys(app.get("outputList").outputs), 3);
          });

          it("should return 400 for an empty or blank name", async () => {
            const outputCount = Object.keys(app.get("outputList").outputs).length;
            for (const name of ["", "  "]) {
              const response = await request(server)
                .post("/api/v2/outputs")
                .send({
                  name,
                  model: "PCA9685",
                  address: "0x40",
                  pin: "1",
                  color: "#82c91e",
                  isPwm: true,
                  isInvertedPwm: false,
                  automationTimeout: 1,
                })
                .expect(400);
              validateMiddlewareValues(response);
              assert.deepEqual(response.body["error"]["details"], ["name must not be empty"]);
            }
            assert.lengthOf(Object.keys(app.get("outputList").outputs), outputCount);
          });

          it("should return 400 for a zone id that is too large, sent as text", async () => {
            const outputCount = Object.keys(app.get("outputList").outputs).length;
            const response = await request(server)
              .post("/api/v2/outputs")
              .send({
                model: "PCA9685",
                address: "0x40",
                name: "Oversized Zone Output",
                pin: "1",
                isPwm: true,
                isInvertedPwm: false,
                color: "#82c91e",
                automationTimeout: 1,
                deviceZoneId: "2147483648",
              })
              .expect(400);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"]["details"], [
              "deviceZoneId must be a whole number",
              "deviceZoneId is not in the expected format",
            ]);
            assert.lengthOf(Object.keys(app.get("outputList").outputs), outputCount);
          });

          it("should return 400 for a zone that does not exist", async () => {
            const outputCount = Object.keys(app.get("outputList").outputs).length;
            const response = await request(server)
              .post("/api/v2/outputs")
              .send({
                model: "PCA9685",
                address: "0x40",
                name: "Missing Zone Output",
                pin: "1",
                isPwm: true,
                isInvertedPwm: false,
                color: "#82c91e",
                automationTimeout: 1,
                deviceZoneId: 999999,
              })
              .expect(400);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"]["details"], [
              "Device zone with ID 999999 not found.",
            ]);
            assert.lengthOf(Object.keys(app.get("outputList").outputs), outputCount);
          });

          it("should return 400 for a subcontroller that does not exist", async () => {
            const outputCount = Object.keys(app.get("outputList").outputs).length;
            const response = await request(server)
              .post("/api/v2/outputs")
              .send({
                name: "Missing Subcontroller Output",
                model: "ESP32_PCA9685",
                subcontrollerId: 999999,
                address: "0x40",
                color: "#82c91e",
                pin: "1",
                isPwm: true,
                isInvertedPwm: false,
                automationTimeout: 1,
              })
              .expect(400);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"]["details"], [
              "Subcontroller with ID 999999 not found.",
            ]);
            assert.lengthOf(Object.keys(app.get("outputList").outputs), outputCount);
          });
        });

        describe("PATCH", async () => {
          it("should return 200", async () => {
            assert.equal(app.get("outputList").outputs[createdOutputId].name, "Test Output");
            const response = await request(server)
              .patch(`/api/v2/outputs/${createdOutputId}`)
              .send({
                name: "Test1 Output",
              })
              .expect(200);
            const content = response.body["content"];
            validateMiddlewareValues(response);
            assert.equal(app.get("outputList").outputs[createdOutputId].name, "Test1 Output");
            assert.containsAllKeys(content.data, outputKeys);
          });

          it("should return 400 for an empty or blank name, and keep the saved one", async () => {
            const output = app.get("outputList").outputs[createdOutputId];
            const savedName = output.name;
            for (const name of ["", "  "]) {
              const response = await request(server)
                .patch(`/api/v2/outputs/${createdOutputId}`)
                .send({ name })
                .expect(400);
              validateMiddlewareValues(response);
              assert.deepEqual(response.body["error"]["details"], ["name must not be empty"]);
            }
            assert.equal(output.name, savedName);
          });

          it("should return 400 for a negative automation timeout, and keep the saved one", async () => {
            const output = app.get("outputList").outputs[createdOutputId];
            const savedTimeout = output.automationTimeout;
            const response = await request(server)
              .patch(`/api/v2/outputs/${createdOutputId}`)
              .send({ automationTimeout: -1 })
              .expect(400);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"]["details"], [
              "automationTimeout must be at least 0",
            ]);
            assert.equal(output.automationTimeout, savedTimeout);
          });

          it("should load an output saved with a negative automation timeout, and allow changing it", async () => {
            const connection = app.get(DI_KEYS.KnexConnection) as Knex;
            const path = `/api/v2/outputs/${createdOutputId}`;
            const output = app.get("outputList").outputs[createdOutputId];
            const { automationTimeout: savedTimeout, name } = output;
            await connection("outputs")
              .where("id", createdOutputId)
              .update({ automationTimeout: -5 });
            try {
              await app.get("outputList").regenerateAsync();
              const loaded = await request(server).get(path).expect(200);
              assert.equal(loaded.body["content"].data[0].automationTimeout, -5);

              const renamed = await request(server).patch(path).send({ name }).expect(200);
              assert.equal(renamed.body["content"].data.automationTimeout, -5);
            } finally {
              const changed = await request(server)
                .patch(path)
                .send({ automationTimeout: savedTimeout })
                .expect(200);
              assert.equal(changed.body["content"].data.automationTimeout, savedTimeout);
            }
          });

          it("should change and clear the zone", async () => {
            const changeResponse = await request(server)
              .patch(`/api/v2/outputs/${createdOutputId}`)
              .send({ deviceZoneId: "2" })
              .expect(200);
            validateMiddlewareValues(changeResponse);
            assert.strictEqual(app.get("outputList").outputs[createdOutputId].deviceZoneId, 2);

            const clearResponse = await request(server)
              .patch(`/api/v2/outputs/${createdOutputId}`)
              .send({ deviceZoneId: null })
              .expect(200);
            validateMiddlewareValues(clearResponse);
            assert.isNull(app.get("outputList").outputs[createdOutputId].deviceZoneId);
          });

          it("should set the failsafe value to hold and then to a value", async () => {
            const holdResponse = await request(server)
              .patch(`/api/v2/outputs/${createdOutputId}`)
              .send({ failsafeValue: null })
              .expect(200);
            validateMiddlewareValues(holdResponse);
            assert.isNull(holdResponse.body["content"].data.failsafeValue);
            assert.isNull(app.get("outputList").outputs[createdOutputId].failsafeValue);

            await request(server)
              .patch(`/api/v2/outputs/${createdOutputId}`)
              .send({ failsafeValue: 40 })
              .expect(200);
            const getResponse = await request(server)
              .get(`/api/v2/outputs/${createdOutputId}`)
              .expect(200);
            assert.strictEqual(getResponse.body["content"].data[0].failsafeValue, 40);
          });

          it("should return 400 for an invalid failsafe value", async () => {
            const response = await request(server)
              .patch(`/api/v2/outputs/${createdOutputId}`)
              .send({ failsafeValue: "hold" })
              .expect(400);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"]["details"], [
              "failsafeValue must be a whole number",
            ]);
            assert.strictEqual(app.get("outputList").outputs[createdOutputId].failsafeValue, 40);
          });

          it("should return 400 for a zone id that is too large, sent as text", async () => {
            const { deviceZoneId } = app.get("outputList").outputs[createdOutputId];
            const response = await request(server)
              .patch(`/api/v2/outputs/${createdOutputId}`)
              .send({ deviceZoneId: "2147483648" })
              .expect(400);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"]["details"], [
              "deviceZoneId must be a whole number",
              "deviceZoneId is not in the expected format",
            ]);
            assert.strictEqual(
              app.get("outputList").outputs[createdOutputId].deviceZoneId,
              deviceZoneId,
            );
          });

          it("should return 400 for a zone that does not exist, and change nothing", async () => {
            const outputPath = `/api/v2/outputs/${createdOutputId}`;
            const before = await request(server).get(outputPath).expect(200);
            const response = await request(server)
              .patch(outputPath)
              .send({ name: "Refused", deviceZoneId: 999999 })
              .expect(400);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"]["details"], [
              "Device zone with ID 999999 not found.",
            ]);
            const after = await request(server).get(outputPath).expect(200);
            for (const key of ["name", "deviceZoneId"]) {
              assert.deepEqual(
                after.body["content"].data[0][key],
                before.body["content"].data[0][key],
              );
            }
            const [saved] = await app.get(DI_KEYS.SprootDB).outputs.getByIdAsync(createdOutputId);
            assert.equal(saved.name, before.body["content"].data[0].name);
          });

          it("should return 400 for a subcontroller that does not exist, and change nothing", async () => {
            const outputPath = `/api/v2/outputs/${createdOutputId}`;
            const before = await request(server).get(outputPath).expect(200);
            const response = await request(server)
              .patch(outputPath)
              .send({ name: "Refused", model: "ESP32_PCA9685", subcontrollerId: 999999 })
              .expect(400);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"]["details"], [
              "Subcontroller with ID 999999 not found.",
            ]);
            const after = await request(server).get(outputPath).expect(200);
            for (const key of ["name", "model", "subcontrollerId"]) {
              assert.deepEqual(
                after.body["content"].data[0][key],
                before.body["content"].data[0][key],
              );
            }
            const [saved] = await app.get(DI_KEYS.SprootDB).outputs.getByIdAsync(createdOutputId);
            assert.equal(saved.name, before.body["content"].data[0].name);
          });

          it("should return 400 for an empty address", async () => {
            const response = await request(server)
              .patch(`/api/v2/outputs/${createdOutputId}`)
              .send({ address: "" })
              .expect(400);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"]["details"], [
              "Missing required field: address",
            ]);
            assert.equal(app.get("outputList").outputs[createdOutputId].address, "0x40");
          });

          it("should return 400 for a null pin", async () => {
            const response = await request(server)
              .patch(`/api/v2/outputs/${createdOutputId}`)
              .send({ pin: null })
              .expect(400);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"]["details"], ["pin must be text"]);
            assert.equal(app.get("outputList").outputs[createdOutputId].pin, "0");
          });

          it("should apply every change when several are sent at once", async () => {
            const ids: number[] = [];
            for (const pin of ["8", "9", "10"]) {
              const created = await request(server)
                .post("/api/v2/outputs")
                .send({
                  model: "PCA9685",
                  address: "0x42",
                  name: `Output ${pin}`,
                  pin,
                  isPwm: true,
                  isInvertedPwm: false,
                  color: "#82c91e",
                  automationTimeout: 1,
                })
                .expect(201);
              ids.push(created.body["content"].data.id);
            }

            await Promise.all(
              ids.map((id) =>
                request(server)
                  .patch(`/api/v2/outputs/${id}`)
                  .send({ name: `Renamed ${id}` })
                  .expect(200),
              ),
            );

            const outputs = app.get("outputList").outputs;
            assert.deepEqual(
              ids.map((id) => outputs[id].name),
              ids.map((id) => `Renamed ${id}`),
            );
            for (const id of ids) {
              await request(server).delete(`/api/v2/outputs/${id}`).expect(200);
            }
          });

          it("should store no subcontroller for a model that has none", async () => {
            const subcontroller = await request(server)
              .post("/api/v2/subcontrollers")
              .send({ name: "Unused Host", hostName: "unused-host.local" })
              .expect(201);
            const subcontrollerId = subcontroller.body["content"].data.id;
            const created = await request(server)
              .post("/api/v2/outputs")
              .send({
                model: "PCA9685",
                subcontrollerId,
                address: "0x42",
                name: "Local Output",
                pin: "12",
                isPwm: true,
                isInvertedPwm: false,
                color: "#82c91e",
                automationTimeout: 1,
              })
              .expect(201);
            const { id } = created.body["content"].data;

            const response = await request(server).get(`/api/v2/outputs/${id}`).expect(200);
            await request(server).delete(`/api/v2/outputs/${id}`).expect(200);
            await request(server).delete(`/api/v2/subcontrollers/${subcontrollerId}`).expect(200);

            assert.isNull(created.body["content"].data.subcontrollerId);
            assert.isNull(response.body["content"].data[0].subcontrollerId);
          });

          it("should ignore inversion while the output is not PWM", async () => {
            const created = await request(server)
              .post("/api/v2/outputs")
              .send({
                model: "PCA9685",
                address: "0x42",
                name: "Relay",
                pin: "11",
                isPwm: false,
                isInvertedPwm: true,
                color: "#82c91e",
                automationTimeout: 1,
              })
              .expect(201);
            const relayId = created.body["content"].data.id;

            await request(server)
              .patch(`/api/v2/outputs/${relayId}`)
              .send({ name: "Renamed Relay" })
              .expect(200);

            const response = await request(server).get(`/api/v2/outputs/${relayId}`).expect(200);
            assert.isFalse(response.body["content"].data[0].isInvertedPwm);
            await request(server).delete(`/api/v2/outputs/${relayId}`).expect(200);
          });

          describe("host", () => {
            let subcontrollerId: number;
            let outputId: number;

            beforeEach(async () => {
              const subcontroller = await request(server)
                .post("/api/v2/subcontrollers")
                .send({ name: "Output Host", hostName: "output-host.local" })
                .expect(201);
              subcontrollerId = subcontroller.body["content"].data.id;
              const output = await request(server)
                .post("/api/v2/outputs")
                .send({
                  model: "ESP32_PCA9685",
                  subcontrollerId,
                  address: "0x41",
                  name: "Hosted Output",
                  pin: "4",
                  isPwm: true,
                  isInvertedPwm: false,
                  color: "#82c91e",
                  automationTimeout: 1,
                })
                .expect(201);
              outputId = output.body["content"].data.id;
            });

            afterEach(async () => {
              await request(server).delete(`/api/v2/outputs/${outputId}`).expect(200);
              await request(server).delete(`/api/v2/subcontrollers/${subcontrollerId}`).expect(200);
            });

            const getOutputAsync = async () =>
              (await request(server).get(`/api/v2/outputs/${outputId}`).expect(200)).body["content"]
                .data[0];

            it("should keep it when it is not sent", async () => {
              await request(server)
                .patch(`/api/v2/outputs/${outputId}`)
                .send({ name: "Renamed" })
                .expect(200);

              const output = await getOutputAsync();
              assert.equal(output.name, "Renamed");
              assert.equal(output.subcontrollerId, subcontrollerId);
            });

            it("should drop it when the new model does not use it", async () => {
              const response = await request(server)
                .patch(`/api/v2/outputs/${outputId}`)
                .send({ model: "PCA9685" })
                .expect(200);
              validateMiddlewareValues(response);
              assert.isNull(response.body["content"].data.subcontrollerId);

              const output = await getOutputAsync();
              assert.equal(output.model, "PCA9685");
              assert.isNull(output.subcontrollerId);
              assert.equal(output.pin, "4");

              const [stored] = await app.get(DI_KEYS.SprootDB).outputs.getByIdAsync(outputId);
              assert.equal(stored.model, "PCA9685");
              assert.isNull(stored.subcontrollerId);
            });

            it("should apply a new address, pin and host, and free the old pin", async () => {
              const otherHost = await request(server)
                .post("/api/v2/subcontrollers")
                .send({ name: "Other Output Host", hostName: "other-output-host.local" })
                .expect(201);
              const otherHostId = otherHost.body["content"].data.id;
              const change = { subcontrollerId: otherHostId, address: "0x43", pin: "6" };

              await request(server).patch(`/api/v2/outputs/${outputId}`).send(change).expect(200);

              assert.deepInclude(await getOutputAsync(), change);
              const freePinsAsync = async (hostId: number, address: string) =>
                (
                  await app
                    .get("outputList")
                    .getAvailableDevices("ESP32_PCA9685", address, true, hostId)
                )[0].pins;
              assert.include(await freePinsAsync(subcontrollerId, "0x41"), "4");
              assert.notInclude(await freePinsAsync(otherHostId, "0x43"), "6");

              await request(server)
                .patch(`/api/v2/outputs/${outputId}`)
                .send({ subcontrollerId })
                .expect(200);
              await request(server).delete(`/api/v2/subcontrollers/${otherHostId}`).expect(200);
            });

            it("should return 400 when null is sent and the model needs it", async () => {
              const response = await request(server)
                .patch(`/api/v2/outputs/${outputId}`)
                .send({ subcontrollerId: null })
                .expect(400);
              validateMiddlewareValues(response);
              assert.deepEqual(response.body["error"]["details"], [
                "Missing required field: subcontrollerId",
              ]);
              assert.equal((await getOutputAsync()).subcontrollerId, subcontrollerId);
            });
          });
        });

        describe("DELETE", async () => {
          it("should return 200", async () => {
            assert.lengthOf(Object.keys(app.get("outputList").outputs), 3);
            const response = await request(server)
              .delete(`/api/v2/outputs/${createdOutputId}`)
              .expect(200);
            validateMiddlewareValues(response);
            assert.lengthOf(Object.keys(app.get("outputList").outputs), 2);
          });

          it("should queue the output's history for purging", async () => {
            const queue = await app.get(DI_KEYS.SprootDB).historyPurge.getQueueAsync();
            assert.isTrue(
              queue.some(
                (entry: { historyTable: string; deviceId: number }) =>
                  entry.historyTable === "output_data" && entry.deviceId === createdOutputId,
              ),
            );
          });

          it("should return 404 for an output that was already deleted", async () => {
            const response = await request(server)
              .delete(`/api/v2/outputs/${createdOutputId}`)
              .expect(404);
            validateMiddlewareValues(response);
          });

          it("should return 404 for the deleted output's data", async () => {
            const response = await request(server)
              .get(`/api/v2/outputs/${createdOutputId}/data`)
              .query({
                "timeRange.start": new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
                "timeRange.end": new Date().toISOString(),
              })
              .expect(404);
            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"]["details"], [
              `Output with ID ${createdOutputId} not found.`,
            ]);
          });
        });
      });
    });

    describe("Power history", () => {
      const HOUR_MS = 60 * 60 * 1000;
      const hourStart = Math.floor(Date.now() / HOUR_MS) * HOUR_MS - 30 * HOUR_MS;
      let knex: Knex;
      let outputId: number;

      const queryAsync = (query: Record<string, unknown>, status = 200) =>
        request(server)
          .get(`/api/v2/outputs/${outputId}/data`)
          .query({
            "timeRange.start": new Date(hourStart).toISOString(),
            "timeRange.end": new Date(hourStart + 2 * HOUR_MS - 1).toISOString(),
            ...query,
          })
          .expect(status);

      before(async function () {
        this.timeout(20000);
        knex = app.get(DI_KEYS.KnexConnection);
        const [row] = await knex("outputs")
          .insert({
            model: "PCA9685",
            address: "0x40",
            name: "Metered",
            color: "#ffffff",
            pin: "15",
            isPwm: false,
            isInvertedPwm: false,
            automationTimeout: 0,
          })
          .returning("id");
        outputId = row.id;
        await knex("output_data").insert(
          Array.from({ length: 120 }, (_, minute) => ({
            output_id: outputId,
            value: 100,
            controlMode: "manual",
            logTime: new Date(hourStart + minute * 60_000),
            watts: minute < 30 ? 120 : minute < 60 ? 60 : null,
            volts: minute < 30 ? 119.5 : null,
            amps: minute < 60 ? 0.125 : null,
          })),
        );
        for (const view of ["output_power_5m", "output_power_1h", "output_power_1d"]) {
          await refreshContinuousAggregateAsync(knex, view);
        }
      });

      after(async () => {
        await knex("output_data").where("output_id", outputId).delete();
        await knex("outputs").where("id", outputId).delete();
      });

      it("returns watts, volts and amps, without the hours that have no reading", async () => {
        const expected = {
          watts: { units: "W", avg: [90], min: [60], max: [120], count: [60] },
          volts: { units: "V", avg: [119.5], min: [119.5], max: [119.5], count: [30] },
          amps: { units: "A", avg: [0.125], min: [0.125], max: [0.125], count: [60] },
        };
        for (const [metric, { units, ...statistics }] of Object.entries(expected)) {
          const response = await queryAsync({
            metric,
            downsample: "1h",
            aggregates: ["avg", "min", "max", "count"],
          });
          validateMiddlewareValues(response);
          const { data, xAxis } = response.body["content"];
          assert.deepEqual(xAxis.values, [new Date(hourStart).toISOString()]);
          assert.deepEqual(data, { id: outputId, name: "Metered", units, statistics });
        }
      });

      it("returns the same energy from the summaries and from the raw rows", async () => {
        for (const downsample of ["5m", "1h", "30 minutes"]) {
          const response = await queryAsync({ metric: "energy", downsample });
          const { data } = response.body["content"];
          assert.equal(data.units, "kWh");
          assert.deepEqual(Object.keys(data.statistics), ["sum"]);
          const total = data.statistics.sum.reduce((sum: number, kwh: number) => sum + kwh, 0);
          assert.closeTo(total, 0.09, 1e-9);
        }
      });

      it("pages through the readings, newest first", async () => {
        const first = await queryAsync({ metric: "energy", downsample: "30 minutes", limit: 1 });
        assert.deepEqual(first.body["content"].data.statistics.sum, [0.03]);
        const cursor = first.body["content"].nextCursor;
        assert.isString(cursor);

        const second = await queryAsync({
          metric: "energy",
          downsample: "30 minutes",
          limit: 1,
          cursor,
        });
        assert.deepEqual(second.body["content"].data.statistics.sum, [0.06]);
        assert.notProperty(second.body["content"], "nextCursor");
      });

      it("still returns the state when no metric is given", async () => {
        const response = await queryAsync({ downsample: "30 minutes", aggregates: "avg" });
        assert.equal(response.body["content"].data.units, "%");
        assert.deepEqual(response.body["content"].data.statistics.avg, [100, 100, 100, 100]);
      });

      it("returns no data for an output without a meter", async () => {
        const response = await request(server)
          .get("/api/v2/outputs/5/data")
          .query({
            "timeRange.start": new Date(hourStart).toISOString(),
            "timeRange.end": new Date().toISOString(),
            metric: "watts",
          })
          .expect(200);
        assert.isNull(response.body["content"].data);
      });

      it("returns 400 for a downsample that is not a usable interval", async () => {
        for (const metric of ["watts", "energy"]) {
          for (const downsample of ["nope", "0 minutes", "1 month 1 day", "constructor"]) {
            const response = await queryAsync({ metric, downsample }, 400);
            assert.deepEqual(response.body["error"].details, [
              "downsample must be a valid, positive interval",
            ]);
          }
        }
      });

      it("returns 400 for an unknown metric or an aggregate it does not have", async () => {
        const unknown = await queryAsync({ metric: "power" }, 400);
        assert.isNotEmpty(unknown.body["error"].details);
        const aggregate = await queryAsync({ metric: "energy", aggregates: "avg" }, 400);
        assert.deepEqual(aggregate.body["error"].details, [
          "aggregates for energy must be among: sum",
        ]);
      });
    });

    describe("SupportedModels", async () => {
      describe("GET", async () => {
        it("should return 200", async () => {
          const response = await request(server)
            .get("/api/v2/outputs/supported-models")
            .expect(200);
          const content = response.body["content"];
          validateMiddlewareValues(response);
          assert.deepEqual(content.data, {
            ESP32_PCA9685: "ESP32 PCA9685",
            OUTPUT_GROUP: "Output Group",
            PCA9685: "PCA9685",
            TPLINK_SMART_PLUG: "TPLink Smart Plug",
          });
        });
      });

      it("should read an id the way it was validated", async () => {
        await request(server).delete("/api/v2/outputs/1e9").expect(404);
        await request(server).patch("/api/v2/outputs/1e9").send({ name: "Renamed" }).expect(404);
        const response = await request(server).get("/api/v2/outputs/1e0").expect(200);
        assert.equal(response.body["content"].data[0].id, 1);
      });

      describe("AvailableDevices", async () => {
        it("should return static PCA9685 options", async () => {
          const response = await request(server)
            .get("/api/v2/outputs/available-devices/PCA9685")
            .expect(200);

          const content = response.body["content"];
          validateMiddlewareValues(response);
          assert.lengthOf(content.data, 64);
          const firstBoard = content.data[0];
          assert.deepEqual(firstBoard.address, "0x40");
          assert.isNull(firstBoard.alias);
          assert.isNull(firstBoard.externalId);
          assert.isNull(firstBoard.subcontrollerId);
          assert.isArray(firstBoard.pins);
          assert.notInclude(firstBoard.pins, "0");
        });

        it("should include used pins when they are not filtered out", async () => {
          const response = await request(server)
            .get("/api/v2/outputs/available-devices/PCA9685?filterUsed=false")
            .expect(200);

          assert.include(response.body["content"].data[0].pins, "0");
        });

        describe("errors", () => {
          const sandbox = sinon.createSandbox();

          afterEach(() => sandbox.restore());

          it("should return 400 for a model or subcontroller that is not valid", async () => {
            for (const path of ["UNKNOWN", "ESP32_PCA9685?subcontrollerId=first"]) {
              const response = await request(server)
                .get(`/api/v2/outputs/available-devices/${path}`)
                .expect(400);
              validateMiddlewareValues(response);
              assert.equal(response.body["error"].name, "Bad Request");
            }
          });

          it("should return 503 when the subcontrollers cannot be read", async () => {
            const sprootDB = app.get(DI_KEYS.SprootDB) as ISprootDB;
            sandbox.stub(sprootDB.subcontrollers, "getAllAsync").rejects(new Error("no database"));

            const response = await request(server)
              .get("/api/v2/outputs/available-devices/ESP32_PCA9685")
              .expect(503);

            validateMiddlewareValues(response);
            assert.deepEqual(response.body["error"], {
              name: "Service Unavailable",
              url: "/api/v2/outputs/available-devices/ESP32_PCA9685",
              details: ["no database"],
            });
          });
        });

        describe("a TP-Link plug with a single outlet", () => {
          const simulatedPlug = new SimulatedDevice({
            model: "hs110",
            address: "127.0.0.2",
            port: 9999,
          });
          let plug: Plug;
          let createdOutputId: number | undefined;

          before(async () => {
            await simulatedPlug.start();
            plug = (await tplinkClient.getDevice({ host: simulatedPlug.address })) as Plug;
            (tplinkClient as EventEmitter).emit("new", plug);
          });

          after(async () => {
            if (createdOutputId !== undefined) {
              await request(server).delete(`/api/v2/outputs/${createdOutputId}`);
            }
            (tplinkClient as EventEmitter).emit("offline", plug);
            await simulatedPlug.stop();
          });

          const getPlugsAsync = async () => {
            const response = await request(server)
              .get("/api/v2/outputs/available-devices/TPLINK_SMART_PLUG")
              .expect(200);
            validateMiddlewareValues(response);
            return response.body["content"].data;
          };

          it("should be offered under its device id, and switch as an output", async () => {
            assert.deepEqual(await getPlugsAsync(), [
              {
                alias: plug.alias,
                address: "127.0.0.2",
                externalId: plug.deviceId,
                pins: null,
                subcontrollerId: null,
              },
            ]);

            const response = await request(server)
              .post("/api/v2/outputs")
              .send({
                model: "TPLINK_SMART_PLUG",
                address: "127.0.0.2",
                name: "Single Plug",
                pin: plug.deviceId,
                isPwm: false,
                isInvertedPwm: false,
                color: "#82c91e",
                automationTimeout: 1,
              })
              .expect(201);
            createdOutputId = response.body["content"].data.id;
            assert.isEmpty(await getPlugsAsync());

            await request(server)
              .put(`/api/v2/outputs/${createdOutputId}/control-mode`)
              .send({ controlMode: "manual" })
              .expect(200);
            await request(server)
              .put(`/api/v2/outputs/${createdOutputId}/manual-state`)
              .send({ value: 100 })
              .expect(200);
            assert.isTrue(await plug.getPowerState());
          });
        });
      });
    });
  });

  describe("Output State Routes", async () => {
    describe("Control Mode", async () => {
      describe("PUT", async () => {
        it("should return 200", async () => {
          assert.equal(app.get("outputList").outputs["1"].state.controlMode, "automatic");
          const response = await request(server)
            .put("/api/v2/outputs/1/control-mode")
            .send({
              controlMode: "manual",
            })
            .expect(200);
          validateMiddlewareValues(response);
          assert.equal(app.get("outputList").outputs["1"].state.controlMode, "manual");
        });
      });
    });

    describe("Manual State", async () => {
      describe("PUT", async () => {
        it("should return 200", async () => {
          assert.equal(app.get("outputList").outputs["1"].state.manual.value, 0);
          const response = await request(server)
            .put("/api/v2/outputs/1/manual-state")
            .send({
              value: 100,
            })
            .expect(200);
          validateMiddlewareValues(response);
          assert.equal(app.get("outputList").outputs["1"].state.manual.value, 100);
        });

        it("should return 400 for a value with a fraction, and keep the state", async () => {
          const response = await request(server)
            .put("/api/v2/outputs/1/manual-state")
            .send({ value: 50.5 })
            .expect(400);
          validateMiddlewareValues(response);
          assert.deepEqual(response.body["error"]["details"], ["value must be a whole number"]);
          assert.equal(app.get("outputList").outputs["1"].state.manual.value, 100);
        });

        it("records when the state was set, as UTC text", async () => {
          const before = new Date().toISOString();
          await request(server)
            .put("/api/v2/outputs/1/manual-state")
            .send({ value: 100 })
            .expect(200);
          const after = new Date().toISOString();

          const response = await request(server).get("/api/v2/outputs/1").expect(200);
          const { logTime } = response.body["content"].data[0].state.manual;
          assert.match(logTime, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
          assert.isTrue(before <= logTime && logTime <= after);
        });
      });
    });

    describe("The parent of an output", async () => {
      const groupIds: number[] = [];

      before(async () => {
        for (const name of ["Group A", "Group B", "Group C"]) {
          const created = await request(server)
            .post("/api/v2/outputs")
            .send({
              model: "OUTPUT_GROUP",
              address: "",
              name,
              pin: "0",
              isPwm: false,
              isInvertedPwm: false,
              color: "#82c91e",
              automationTimeout: 0,
            })
            .expect(201);
          groupIds.push(created.body["content"].data.id);
        }
      });

      afterEach(async () => {
        const connection = app.get(DI_KEYS.KnexConnection) as Knex;
        await connection("outputs").whereIn("id", groupIds).update({ parentOutputId: null });
        await connection("outputs").where("id", 1).update({ parentOutputId: null });
        await (app.get(DI_KEYS.OutputList) as OutputList).regenerateAsync();
      });

      after(async () => {
        for (const id of groupIds) {
          await request(server).delete(`/api/v2/outputs/${id}`).expect(200);
        }
      });

      async function setParentAsync(outputId: number, parentOutputId: number) {
        await request(server)
          .patch(`/api/v2/outputs/${outputId}`)
          .send({ parentOutputId })
          .expect(200);
      }

      /** Sends a name as well, to show that nothing of a refused request is applied. */
      async function assertRefusedAsync(outputId: number, parentOutputId: number, detail: string) {
        const connection = app.get(DI_KEYS.KnexConnection) as Knex;
        const savedBefore = await connection("outputs").where("id", outputId).first();
        const before = await request(server).get(`/api/v2/outputs/${outputId}`).expect(200);

        const response = await request(server)
          .patch(`/api/v2/outputs/${outputId}`)
          .send({ name: "Refused", parentOutputId })
          .expect(400);

        validateMiddlewareValues(response);
        assert.deepEqual(response.body["error"]["details"], [detail]);
        const after = await request(server).get(`/api/v2/outputs/${outputId}`).expect(200);
        for (const key of ["name", "parentOutputId", "state"]) {
          assert.deepEqual(after.body["content"].data[0][key], before.body["content"].data[0][key]);
        }
        const saved = await connection("outputs").where("id", outputId).first();
        assert.equal(saved.name, savedBefore.name);
        assert.equal(saved.parentOutputId, savedBefore.parentOutputId);
      }

      it("should return 400 for the output itself", async () => {
        await assertRefusedAsync(groupIds[0]!, groupIds[0]!, "Output cannot be its own parent.");
      });

      it("should return 400 for an output that does not exist", async () => {
        await assertRefusedAsync(1, 2147483647, "Parent output with ID 2147483647 not found.");
      });

      it("should return 400 for an output that is not a group", async () => {
        await assertRefusedAsync(1, 5, "Parent output with ID 5 is not an output group.");
      });

      it("should return 400 for a group in another group", async () => {
        const [a, b] = groupIds as [number, number];
        await assertRefusedAsync(a, b, "An output group cannot be in another output group.");
      });

      it("should return 400 when an output in a group becomes a group", async () => {
        const [a] = groupIds as [number];
        await setParentAsync(1, a);

        const response = await request(server)
          .patch("/api/v2/outputs/1")
          .send({ model: "OUTPUT_GROUP" })
          .expect(400);

        validateMiddlewareValues(response);
        assert.deepEqual(response.body["error"]["details"], [
          "An output group cannot be in another output group.",
        ]);
        const after = await request(server).get("/api/v2/outputs/1").expect(200);
        assert.equal(after.body["content"].data[0].model, "PCA9685");
      });

      for (const { name, isLoop } of [
        { name: "is saved in another group", isLoop: false },
        { name: "and another are saved in each other", isLoop: true },
      ]) {
        it(`should keep serving and controlling a group that ${name}`, async () => {
          const [a, b] = groupIds as [number, number];
          const connection = app.get(DI_KEYS.KnexConnection) as Knex;
          const unhandled: unknown[] = [];
          const onUnhandled = (reason: unknown) => unhandled.push(reason);
          process.on("unhandledRejection", onUnhandled);
          try {
            await setParentAsync(1, a);
            await connection("outputs").where("id", a).update({ parentOutputId: b });
            if (isLoop) {
              await connection("outputs").where("id", b).update({ parentOutputId: a });
            }
            await (app.get(DI_KEYS.OutputList) as OutputList).regenerateAsync();

            const response = await request(server).get("/api/v2/outputs").expect(200);
            const parents = Object.fromEntries(
              response.body["content"].data.map(
                ({ id, parentOutputId }: { id: number; parentOutputId: number | null }) => [
                  id,
                  parentOutputId,
                ],
              ),
            );
            assert.equal(parents[1], a);
            assert.isNull(parents[a]);
            assert.isNull(parents[b]);

            await request(server)
              .put(`/api/v2/outputs/${a}/control-mode`)
              .send({ controlMode: "manual" })
              .expect(200);
            await request(server)
              .put(`/api/v2/outputs/${a}/manual-state`)
              .send({ value: 100 })
              .expect(200);
            const child = await request(server).get("/api/v2/outputs/1").expect(200);
            assert.equal(child.body["content"].data[0].state.manual.value, 100);

            await request(server).patch(`/api/v2/outputs/${a}`).send({ name: "Saved" }).expect(200);
            const saved = await connection("outputs").where("id", a).first();
            assert.isNull(saved.parentOutputId);
            await new Promise((resolve) => setImmediate(resolve));
            assert.isEmpty(unhandled);
          } finally {
            process.off("unhandledRejection", onUnhandled);
            await request(server)
              .put(`/api/v2/outputs/${a}/control-mode`)
              .send({ controlMode: "automatic" });
          }
        });
      }
    });

    describe("An output in a group", async () => {
      it("should return 409 for its control mode and manual state", async () => {
        const created = await request(server)
          .post("/api/v2/outputs")
          .send({
            model: "OUTPUT_GROUP",
            address: "",
            name: "Group",
            pin: "0",
            isPwm: false,
            isInvertedPwm: false,
            color: "#82c91e",
            automationTimeout: 0,
          })
          .expect(201);
        const parentOutputId = created.body["content"].data.id;
        await request(server).patch("/api/v2/outputs/1").send({ parentOutputId }).expect(200);

        try {
          await request(server)
            .put("/api/v2/outputs/1/control-mode")
            .send({ controlMode: "manual" })
            .expect(409);
          await request(server)
            .put("/api/v2/outputs/1/manual-state")
            .send({ value: 100 })
            .expect(409);
        } finally {
          await request(server).patch("/api/v2/outputs/1").send({ parentOutputId: null });
          await request(server).delete(`/api/v2/outputs/${parentOutputId}`);
        }
      });
    });
  });
});
