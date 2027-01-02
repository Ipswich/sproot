import {
  CycleCurve,
  evaluateOutputCurve,
  SensorCurve,
  SunCurve,
} from "@sproot/common/automation/OutputCurve";
import { applyOutputVariation } from "@sproot/common/automation/OutputVariation";
import { assert } from "chai";
import { NotificationEpisodeTracker } from "../../automation/notifications/NotificationEpisodeTracker";
import request from "supertest";
import { delayAsync, validateMiddlewareValues } from "../utils";
import { app, server } from "../setup";
import { DI_KEYS } from "../../utils/DependencyInjectionConstants";
import { AutomationService } from "../../automation/AutomationService";
import { IConditionEvaluations } from "../../automation/IAutomationEventPayload";
import { ISprootDB } from "../../database/ISprootDB";
import { ReadingType } from "@sproot/common/sensors/ReadingType";
import { SensorList } from "../../sensors/list/SensorList";
import { OutputPower } from "../../outputs/base/IOutputBase";
import { OutputList } from "../../outputs/list/OutputList";

describe("API Tests", function () {
  this.timeout(5000);

  describe("Automation Routes", async () => {
    describe("GET", async () => {
      it("should return 200 and all automations", async () => {
        const response = await request(server).get("/api/v2/automations").expect(200);
        const content = response.body["content"];
        validateMiddlewareValues(response);
        assert.lengthOf(content.data, 2);
        assert.containsAllKeys(content.data[0], ["id", "name", "operator", "enabled", "triggered"]);
        assert.containsAllKeys(content.data[1], ["id", "name", "operator", "enabled", "triggered"]);
      });

      it("should return 200 and a single automation", async () => {
        const response = await request(server).get("/api/v2/automations/1").expect(200);
        const content = response.body["content"];
        validateMiddlewareValues(response);
        assert.containsAllKeys(content.data, ["id", "name", "operator", "enabled", "triggered"]);
      });

      it("should expose when an automation has evaluated to true", async () => {
        const automationService = app.get(DI_KEYS.AutomationService) as AutomationService;
        let automationId: number | undefined;

        try {
          const createAutomationResponse = await request(server)
            .post("/api/v2/automations")
            .send({
              name: "Triggered Automation",
              operator: "or",
            })
            .expect(201);
          validateMiddlewareValues(createAutomationResponse);
          automationId = createAutomationResponse.body["content"].data.id;

          const createConditionResponse = await request(server)
            .post(`/api/v2/automations/${automationId}/conditions/time`)
            .send({
              groupType: "oneOf",
              startTime: "00:00",
              endTime: "23:59",
            })
            .expect(201);
          validateMiddlewareValues(createConditionResponse);

          await automationService.evaluateAllAutomationsAsync(new Date("2026-08-10T10:00:00Z"));

          const response = await request(server).get("/api/v2/automations").expect(200);
          validateMiddlewareValues(response);

          const triggeredAutomation = response.body["content"].data.find(
            (automation: { id: number }) => automation.id === automationId,
          );

          assert.isTrue(triggeredAutomation.triggered);
        } finally {
          if (automationId !== undefined) {
            const deleteAutomationResponse = await request(server)
              .delete(`/api/v2/automations/${automationId}`)
              .expect(200);
            validateMiddlewareValues(deleteAutomationResponse);
          }
        }
      });
    });

    describe("Create, Update, Delete", async () => {
      let createdAutomationId: number;

      describe("POST", async () => {
        it("should return 201", async () => {
          assert.lengthOf(await app.get("sprootDB").automations.getAllAsync(), 2);
          const response = await request(server)
            .post("/api/v2/automations")
            .send({
              name: "Test Automation",
              operator: "or",
            })
            .expect(201);
          createdAutomationId = response.body["content"].data.id;
          assert.lengthOf(await app.get("sprootDB").automations.getAllAsync(), 3);
        });
      });
      describe("PATCH", async () => {
        it("should return 200", async () => {
          assert.equal(
            (await app.get("sprootDB").automations.getByIdAsync(createdAutomationId))[0].name,
            "Test Automation",
          );
          await request(server)
            .patch(`/api/v2/automations/${createdAutomationId}`)
            .send({
              name: "Test1 Automation",
              operator: "and",
            })
            .expect(200);
          assert.equal(
            (await app.get("sprootDB").automations.getByIdAsync(createdAutomationId))[0].name,
            "Test1 Automation",
          );
        });
      });
      describe("DELETE", async () => {
        it("should return 200", async () => {
          assert.lengthOf(await app.get("sprootDB").automations.getAllAsync(), 3);
          await request(server).delete(`/api/v2/automations/${createdAutomationId}`).expect(200);
          assert.lengthOf(await app.get("sprootDB").automations.getAllAsync(), 2);
        });
      });
    });
  });

  describe("Automation Condition Routes", async () => {
    describe("GET", async () => {
      it("should return 200 and all conditions", async () => {
        const response = await request(server).get("/api/v2/automations/1/conditions").expect(200);
        const content = response.body["content"];
        validateMiddlewareValues(response);
        assert.lengthOf(content.data.sensor.oneOf, 2);
        assert.lengthOf(content.data.output.oneOf, 2);
        assert.lengthOf(content.data.time.oneOf, 2);
        assert.lengthOf(content.data.weekday.oneOf, 2);
        assert.lengthOf(content.data.month.oneOf, 2);
      });
    });

    describe("Sensor Conditions", async () => {
      describe("GET", async () => {
        it("should return 200 and all sensor conditions", async () => {
          const response = await request(server)
            .get("/api/v2/automations/1/conditions/sensor")
            .expect(200);
          const content = response.body["content"];
          validateMiddlewareValues(response);
          assert.lengthOf(content.data.oneOf, 2);
        });

        it("should return 200 and a single sensor condition", async () => {
          const response = await request(server)
            .get("/api/v2/automations/1/conditions/sensor/1")
            .expect(200);
          const content = response.body["content"];
          validateMiddlewareValues(response);
          assert.containsAllKeys(content.data, [
            "id",
            "automationId",
            "groupType",
            "operator",
            "comparisonValue",
            "sensorId",
            "readingType",
          ]);
          assert.isNumber(content.data.comparisonValue);
        }).timeout(5000);
      });
      describe("Create, Update, Delete", async () => {
        describe("POST", async () => {
          it("should return 201", async () => {
            assert.lengthOf(await app.get("sprootDB").automations.conditions.sensor.getAsync(1), 2);
            await request(server)
              .post("/api/v2/automations/1/conditions/sensor")
              .send({
                groupType: "oneOf",
                operator: "greater",
                comparisonValue: 20,
                comparisionLookback: 3,
                sensorId: 1,
                readingType: "temperature",
              })
              .expect(201);
            assert.lengthOf(await app.get("sprootDB").automations.conditions.sensor.getAsync(1), 3);
          });
        });

        describe("PATCH", async () => {
          it("should return 200", async () => {
            assert.equal(
              (await app.get("sprootDB").automations.conditions.sensor.getAsync(1))[2]
                .comparisonValue,
              20,
            );
            await request(server)
              .patch("/api/v2/automations/1/conditions/sensor/3")
              .send({
                comparisonValue: 30,
              })
              .expect(200);
            assert.equal(
              (await app.get("sprootDB").automations.conditions.sensor.getAsync(1))[2]
                .comparisonValue,
              30,
            );
          });
        });

        describe("DELETE", async () => {
          it("should return 200", async () => {
            assert.lengthOf(await app.get("sprootDB").automations.conditions.sensor.getAsync(1), 3);
            await request(server).delete("/api/v2/automations/1/conditions/sensor/3").expect(200);
            assert.lengthOf(await app.get("sprootDB").automations.conditions.sensor.getAsync(1), 2);
          });
        });
      });
    });

    describe("Output Conditions", async () => {
      describe("GET", async () => {
        it("should return 200 and all output conditions", async () => {
          const response = await request(server)
            .get("/api/v2/automations/1/conditions/output")
            .expect(200);
          const content = response.body["content"];
          validateMiddlewareValues(response);
          assert.lengthOf(content.data.oneOf, 2);
        });

        it("should return 200 and a single output condition", async () => {
          const response = await request(server)
            .get("/api/v2/automations/1/conditions/output/1")
            .expect(200);
          const content = response.body["content"];
          validateMiddlewareValues(response);
          assert.containsAllKeys(content.data, [
            "id",
            "automationId",
            "groupType",
            "operator",
            "comparisonValue",
            "outputId",
          ]);
          assert.isNumber(content.data.comparisonValue);
        });
      });

      describe("Create, Update, Delete", async () => {
        describe("POST", async () => {
          it("should return 201", async () => {
            assert.lengthOf(await app.get("sprootDB").automations.conditions.output.getAsync(1), 2);
            await request(server)
              .post("/api/v2/automations/1/conditions/output")
              .send({
                groupType: "oneOf",
                operator: "greater",
                comparisonValue: 20,
                comparisionLookback: 3,
                outputId: 1,
              })
              .expect(201);
            assert.lengthOf(await app.get("sprootDB").automations.conditions.output.getAsync(1), 3);
          });
        });

        describe("PATCH", async () => {
          it("should return 200", async () => {
            assert.equal(
              (await app.get("sprootDB").automations.conditions.output.getAsync(1))[2]
                .comparisonValue,
              20,
            );
            await request(server)
              .patch("/api/v2/automations/1/conditions/output/3")
              .send({
                comparisonValue: 30,
              })
              .expect(200);
            assert.equal(
              (await app.get("sprootDB").automations.conditions.output.getAsync(1))[2]
                .comparisonValue,
              30,
            );
          });
        });

        describe("DELETE", async () => {
          it("should return 200", async () => {
            assert.lengthOf(await app.get("sprootDB").automations.conditions.output.getAsync(1), 3);
            await request(server).delete("/api/v2/automations/1/conditions/output/3").expect(200);
            assert.lengthOf(await app.get("sprootDB").automations.conditions.output.getAsync(1), 2);
          });
        });

        describe("on power", async () => {
          const url = "/api/v2/automations/1/conditions/output";
          const body = {
            groupType: "allOf",
            operator: "less",
            comparisonValue: 5,
            comparisonLookback: 2,
            outputId: 1,
            metric: "watts",
          };

          function setPower(power: OutputPower | null) {
            const { outputs } = app.get("outputList") as OutputList;
            Object.defineProperty(outputs["1"], "power", { configurable: true, get: () => power });
          }

          beforeEach(() =>
            setPower({ watts: null, volts: null, amps: null, isPartial: false, logTime: null }),
          );
          afterEach(() => {
            const { outputs } = app.get("outputList") as OutputList;
            Reflect.deleteProperty(outputs["1"]!, "power");
          });

          it("can be created, read, changed and deleted", async () => {
            const created = await request(server).post(url).send(body).expect(201);
            const { id } = created.body.content.data;
            assert.equal(created.body.content.data.metric, "watts");
            try {
              const saved = await request(server).get(`${url}/${id}`).expect(200);
              assert.equal(saved.body.content.data.metric, "watts");
              assert.equal(saved.body.content.data.comparisonValue, 5);

              await request(server)
                .patch(`${url}/${id}`)
                .send({ comparisonValue: 7.5 })
                .expect(200);
              const changed = await request(server).get(`${url}/${id}`).expect(200);
              assert.equal(changed.body.content.data.metric, "watts");
              assert.equal(changed.body.content.data.comparisonValue, 7.5);

              await request(server).patch(`${url}/${id}`).send({ comparisonValue: -1 }).expect(400);
              await request(server).patch(`${url}/${id}`).send({ metric: "volts" }).expect(400);
              await request(server).patch(`${url}/${id}`).send({ metric: "value" }).expect(200);
              const level = await request(server).get(`${url}/${id}`).expect(200);
              assert.equal(level.body.content.data.metric, "value");
            } finally {
              await request(server).delete(`${url}/${id}`).expect(200);
            }
          });

          it("compares the level without a metric", async () => {
            const { metric: _metric, ...levelBody } = body;
            const created = await request(server).post(url).send(levelBody).expect(201);
            const { id, metric } = created.body.content.data;
            await request(server).delete(`${url}/${id}`).expect(200);
            assert.equal(metric, "value");
          });

          for (const { name, change, detail } of [
            {
              name: "an unknown metric",
              change: { metric: "volts" },
              detail: "metric must be one of value, watts",
            },
            {
              name: "negative watts",
              change: { comparisonValue: -1 },
              detail: "Comparison value must be 0 or more for watts.",
            },
          ]) {
            it(`rejects ${name}`, async () => {
              const response = await request(server)
                .post(url)
                .send({ ...body, ...change })
                .expect(400);
              assert.deepEqual(response.body.error.details, [detail]);
            });
          }

          it("rejects an output without a meter", async () => {
            setPower(null);
            const response = await request(server).post(url).send(body).expect(400);
            assert.deepEqual(response.body.error.details, ["Output has no power meter."]);
          });
        });
      });
    });

    describe("Time Conditions", async () => {
      describe("GET", async () => {
        it("should return 200 and all time conditions", async () => {
          const response = await request(server)
            .get("/api/v2/automations/1/conditions/time")
            .expect(200);
          const content = response.body["content"];
          validateMiddlewareValues(response);
          assert.lengthOf(content.data.oneOf, 2);
        });

        it("should return 200 and a single time condition", async () => {
          const response = await request(server)
            .get("/api/v2/automations/1/conditions/time/1")
            .expect(200);
          const content = response.body["content"];
          validateMiddlewareValues(response);
          assert.containsAllKeys(content.data, [
            "id",
            "automationId",
            "groupType",
            "startTime",
            "startOffsetSeconds",
            "endTime",
            "endOffsetSeconds",
            "repeatInterval",
            "repeatDuration",
            "phaseAnchorType",
            "phaseAnchorValue",
          ]);
        });
      });

      describe("Create, Update, Delete", async () => {
        let createdTimeConditionId: number;

        describe("POST", async () => {
          it("should return 201", async () => {
            assert.lengthOf(await app.get("sprootDB").automations.conditions.time.getAsync(1), 2);
            const response = await request(server)
              .post("/api/v2/automations/1/conditions/time")
              .send({
                groupType: "oneOf",
                startTime: "00:00",
                endTime: "11:59",
              })
              .expect(201);
            createdTimeConditionId = response.body["content"].data.id;
            assert.lengthOf(await app.get("sprootDB").automations.conditions.time.getAsync(1), 3);
          });

          it("should create a repeating time condition", async () => {
            const response = await request(server)
              .post("/api/v2/automations/1/conditions/time")
              .send({
                groupType: "oneOf",
                startTime: "08:00",
                endTime: "17:00",
                repeatInterval: 30,
                repeatDuration: 10,
                phaseAnchorType: "default",
              })
              .expect(201);

            assert.equal(response.body.content.data.repeatInterval, 30);
            assert.equal(response.body.content.data.repeatDuration, 10);
            assert.equal(response.body.content.data.phaseAnchorType, "default");
            assert.isNull(response.body.content.data.phaseAnchorValue);

            await request(server)
              .delete(`/api/v2/automations/1/conditions/time/${response.body.content.data.id}`)
              .expect(200);
          });

          it("should reject a time condition when repeatDuration >= repeatInterval", async () => {
            await request(server)
              .post("/api/v2/automations/1/conditions/time")
              .send({
                groupType: "oneOf",
                startTime: "08:00",
                endTime: "17:00",
                repeatInterval: 30,
                repeatDuration: 30,
                phaseAnchorType: "default",
              })
              .expect(400);

            await request(server)
              .post("/api/v2/automations/1/conditions/time")
              .send({
                groupType: "oneOf",
                startTime: "08:00",
                endTime: "17:00",
                repeatInterval: 30,
                repeatDuration: 45,
                phaseAnchorType: "default",
              })
              .expect(400);
          });

          it("should reject dynamic time points when location settings are missing", async () => {
            await request(server)
              .patch("/api/v2/settings")
              .send({
                "system.latitude": null,
                "system.longitude": null,
              })
              .expect(200);

            await request(server)
              .post("/api/v2/automations/1/conditions/time")
              .send({
                groupType: "oneOf",
                startTime: "sunrise",
              })
              .expect(400);
          });

          it("should create a dynamic time condition when location settings are configured", async () => {
            await request(server)
              .patch("/api/v2/settings")
              .send({
                "system.latitude": "40.7128",
                "system.longitude": "-74.0060",
              })
              .expect(200);

            const response = await request(server)
              .post("/api/v2/automations/1/conditions/time")
              .send({
                groupType: "oneOf",
                startTime: "goldenHourEnd",
                endTime: "nauticalDusk",
                repeatInterval: 30,
                repeatDuration: 10,
                phaseAnchorType: "clock",
                phaseAnchorValue: "sunset",
              })
              .expect(201);

            assert.equal(response.body.content.data.startTime, "goldenHourEnd");
            assert.equal(response.body.content.data.endTime, "nauticalDusk");
            assert.equal(response.body.content.data.phaseAnchorValue, "sunset");

            await request(server)
              .delete(`/api/v2/automations/1/conditions/time/${response.body.content.data.id}`)
              .expect(200);
          });

          it("should persist dynamic time offsets on creation", async () => {
            await request(server)
              .patch("/api/v2/settings")
              .send({
                "system.latitude": "40.7128",
                "system.longitude": "-74.0060",
              })
              .expect(200);

            const response = await request(server)
              .post("/api/v2/automations/1/conditions/time")
              .send({
                groupType: "oneOf",
                startTime: "sunrise",
                startOffsetSeconds: -300,
                endTime: "sunset",
                endOffsetSeconds: 7200,
              })
              .expect(201);

            assert.equal(response.body.content.data.startTime, "sunrise");
            assert.equal(response.body.content.data.startOffsetSeconds, -300);
            assert.equal(response.body.content.data.endTime, "sunset");
            assert.equal(response.body.content.data.endOffsetSeconds, 7200);

            const stored = (await app.get("sprootDB").automations.conditions.time.getAsync(1)).find(
              (condition: { id: number }) => condition.id === response.body.content.data.id,
            );

            assert.equal(stored?.startOffsetSeconds, -300);
            assert.equal(stored?.endOffsetSeconds, 7200);

            await request(server)
              .delete(`/api/v2/automations/1/conditions/time/${response.body.content.data.id}`)
              .expect(200);
          });
        });

        describe("PATCH", async () => {
          it("should return 200", async () => {
            const beforeUpdate = (
              await app.get("sprootDB").automations.conditions.time.getAsync(1)
            ).find((condition: { id: number }) => condition.id === createdTimeConditionId);

            assert.equal(beforeUpdate?.startTime, "00:00");
            await request(server)
              .patch(`/api/v2/automations/1/conditions/time/${createdTimeConditionId}`)
              .send({
                startTime: "01:00",
              })
              .expect(200);

            const updatedCondition = (
              await app.get("sprootDB").automations.conditions.time.getAsync(1)
            ).find((condition: { id: number }) => condition.id === createdTimeConditionId);

            assert.equal(updatedCondition?.startTime, "01:00");
          });

          it("should update a time condition with repeat settings", async () => {
            const createResponse = await request(server)
              .post("/api/v2/automations/1/conditions/time")
              .send({
                groupType: "oneOf",
                startTime: "23:30",
                endTime: "04:00",
              })
              .expect(201);

            await request(server)
              .patch(`/api/v2/automations/1/conditions/time/${createResponse.body.content.data.id}`)
              .send({
                repeatInterval: 17,
                repeatDuration: 5,
                phaseAnchorType: "window",
              })
              .expect(200);

            const updated = (
              await app.get("sprootDB").automations.conditions.time.getAsync(1)
            ).find(
              (condition: { id: number }) => condition.id === createResponse.body.content.data.id,
            );

            assert.equal(updated.repeatInterval, 17);
            assert.equal(updated.repeatDuration, 5);
            assert.equal(updated.phaseAnchorType, "window");

            await request(server)
              .delete(
                `/api/v2/automations/1/conditions/time/${createResponse.body.content.data.id}`,
              )
              .expect(200);
          });

          it("should update dynamic time offsets", async () => {
            await request(server)
              .patch("/api/v2/settings")
              .send({
                "system.latitude": "40.7128",
                "system.longitude": "-74.0060",
              })
              .expect(200);

            const createResponse = await request(server)
              .post("/api/v2/automations/1/conditions/time")
              .send({
                groupType: "oneOf",
                startTime: "sunrise",
                endTime: "sunset",
              })
              .expect(201);

            await request(server)
              .patch(`/api/v2/automations/1/conditions/time/${createResponse.body.content.data.id}`)
              .send({
                startOffsetSeconds: -600,
                endOffsetSeconds: 1800,
              })
              .expect(200);

            const updated = (
              await app.get("sprootDB").automations.conditions.time.getAsync(1)
            ).find(
              (condition: { id: number }) => condition.id === createResponse.body.content.data.id,
            );

            assert.equal(updated?.startOffsetSeconds, -600);
            assert.equal(updated?.endOffsetSeconds, 1800);

            await request(server)
              .delete(
                `/api/v2/automations/1/conditions/time/${createResponse.body.content.data.id}`,
              )
              .expect(200);
          });
        });

        describe("DELETE", async () => {
          it("should return 200", async () => {
            assert.lengthOf(await app.get("sprootDB").automations.conditions.time.getAsync(1), 3);
            await request(server)
              .delete(`/api/v2/automations/1/conditions/time/${createdTimeConditionId}`)
              .expect(200);
            assert.lengthOf(await app.get("sprootDB").automations.conditions.time.getAsync(1), 2);
          });
        });
      });
    });

    describe("Weekday Conditions", async () => {
      describe("GET", async () => {
        it("should return 200 and all weekday conditions", async () => {
          const response = await request(server)
            .get("/api/v2/automations/1/conditions/weekday")
            .expect(200);
          const content = response.body["content"];
          validateMiddlewareValues(response);
          assert.lengthOf(content.data.oneOf, 2);
        });

        it("should return 200 and a single weekday condition", async () => {
          const response = await request(server)
            .get("/api/v2/automations/1/conditions/weekday/1")
            .expect(200);
          const content = response.body["content"];
          validateMiddlewareValues(response);
          assert.containsAllKeys(content.data, ["id", "automationId", "groupType", "weekdays"]);
        });
      });

      describe("Create, Update, Delete", async () => {
        describe("POST", async () => {
          it("should return 201", async () => {
            assert.lengthOf(
              await app.get("sprootDB").automations.conditions.weekday.getAsync(1),
              2,
            );
            await request(server)
              .post("/api/v2/automations/1/conditions/weekday")
              .send({
                groupType: "oneOf",
                weekdays: 5,
              })
              .expect(201);
            assert.lengthOf(
              await app.get("sprootDB").automations.conditions.weekday.getAsync(1),
              3,
            );
          });
        });

        describe("PATCH", async () => {
          it("should return 200", async () => {
            assert.equal(
              (await app.get("sprootDB").automations.conditions.weekday.getAsync(1))[2].weekdays,
              5,
            );
            await request(server)
              .patch("/api/v2/automations/1/conditions/weekday/3")
              .send({
                weekdays: 6,
              })
              .expect(200);
            assert.equal(
              (await app.get("sprootDB").automations.conditions.weekday.getAsync(1))[2].weekdays,
              6,
            );
          });
        });

        describe("DELETE", async () => {
          it("should return 200", async () => {
            assert.lengthOf(
              await app.get("sprootDB").automations.conditions.weekday.getAsync(1),
              3,
            );
            await request(server).delete("/api/v2/automations/1/conditions/weekday/3").expect(200);
            assert.lengthOf(
              await app.get("sprootDB").automations.conditions.weekday.getAsync(1),
              2,
            );
          });
        });
      });
    });

    describe("Month Conditions", async () => {
      describe("GET", async () => {
        it("should return 200 and all month conditions", async () => {
          const response = await request(server)
            .get("/api/v2/automations/1/conditions/month")
            .expect(200);
          const content = response.body["content"];
          validateMiddlewareValues(response);
          assert.lengthOf(content.data.oneOf, 2);
        });

        it("should return 200 and a single month condition", async () => {
          const response = await request(server)
            .get("/api/v2/automations/1/conditions/month/1")
            .expect(200);
          const content = response.body["content"];
          validateMiddlewareValues(response);
          assert.containsAllKeys(content.data, ["id", "automationId", "groupType", "months"]);
        });
      });

      describe("Create, Update, Delete", async () => {
        describe("POST", async () => {
          it("should return 201", async () => {
            assert.lengthOf(await app.get("sprootDB").automations.conditions.month.getAsync(1), 2);
            await request(server)
              .post("/api/v2/automations/1/conditions/month")
              .send({
                groupType: "oneOf",
                months: 13,
              })
              .expect(201);
            assert.lengthOf(await app.get("sprootDB").automations.conditions.month.getAsync(1), 3);
          });
        });

        describe("PATCH", async () => {
          it("should return 200", async () => {
            assert.equal(
              (await app.get("sprootDB").automations.conditions.month.getAsync(1))[2].months,
              13,
            );
            await request(server)
              .patch("/api/v2/automations/1/conditions/month/3")
              .send({
                months: 14,
              })
              .expect(200);
            assert.equal(
              (await app.get("sprootDB").automations.conditions.month.getAsync(1))[2].months,
              14,
            );
          });
        });

        describe("DELETE", async () => {
          it("should return 200", async () => {
            assert.lengthOf(await app.get("sprootDB").automations.conditions.month.getAsync(1), 3);
            await request(server).delete("/api/v2/automations/1/conditions/month/3").expect(200);
            assert.lengthOf(await app.get("sprootDB").automations.conditions.month.getAsync(1), 2);
          });
        });
      });
    });

    describe("DateRange Conditions", async () => {
      describe("GET", async () => {
        it("should return 200 and all date range conditions", async () => {
          const response = await request(server)
            .get("/api/v2/automations/1/conditions/date-range")
            .expect(200);
          const content = response.body["content"];
          validateMiddlewareValues(response);
          assert.lengthOf(content.data.oneOf, 2);
        });

        it("should return 200 and a single date range condition", async () => {
          const response = await request(server)
            .get("/api/v2/automations/1/conditions/date-range/1")
            .expect(200);
          const content = response.body["content"];
          validateMiddlewareValues(response);
          assert.containsAllKeys(content.data, [
            "id",
            "automationId",
            "groupType",
            "startMonth",
            "startDate",
            "endMonth",
            "endDate",
          ]);
        });
      });

      describe("Create, Update, Delete", async () => {
        describe("POST", async () => {
          it("should return 201", async () => {
            assert.lengthOf(
              await app.get("sprootDB").automations.conditions.dateRange.getAsync(1),
              2,
            );
            await request(server)
              .post("/api/v2/automations/1/conditions/date-range")
              .send({
                groupType: "oneOf",
                startMonth: 1,
                startDate: 1,
                endMonth: 1,
                endDate: 31,
              })
              .expect(201);
            assert.lengthOf(
              await app.get("sprootDB").automations.conditions.dateRange.getAsync(1),
              3,
            );
          });
        });

        describe("PATCH", async () => {
          it("should return 200", async () => {
            assert.equal(
              (await app.get("sprootDB").automations.conditions.dateRange.getAsync(1))[2]
                .startMonth,
              1,
            );
            await request(server)
              .patch("/api/v2/automations/1/conditions/date-range/3")
              .send({
                startMonth: 6,
              })
              .expect(200);
            assert.equal(
              (await app.get("sprootDB").automations.conditions.dateRange.getAsync(1))[2]
                .startMonth,
              6,
            );
          });
        });

        describe("DELETE", async () => {
          it("should return 200", async () => {
            assert.lengthOf(
              await app.get("sprootDB").automations.conditions.dateRange.getAsync(1),
              3,
            );
            await request(server)
              .delete("/api/v2/automations/1/conditions/date-range/3")
              .expect(200);
            assert.lengthOf(
              await app.get("sprootDB").automations.conditions.dateRange.getAsync(1),
              2,
            );
          });
        });
      });
    });
  });

  describe("Output Action Routes", async () => {
    describe("GET", async () => {
      it("should return 200 and all output actions", async () => {
        const response = await request(server).get("/api/v2/output-actions").expect(200);
        const content = response.body["content"];
        validateMiddlewareValues(response);
        assert.lengthOf(content.data, 5);
        for (let i = 0; i < content.data.length; i++) {
          assert.containsAllKeys(content.data[i], [
            "id",
            "automationId",
            "outputId",
            "value",
            "precedence",
          ]);
        }
      });

      it("should list the output actions in the same order after an edit", async () => {
        const listIdsAsync = async (): Promise<number[]> =>
          (await request(server).get("/api/v2/output-actions").expect(200)).body.content.data.map(
            ({ id }: { id: number }) => id,
          );
        const ids = await listIdsAsync();
        assert.deepEqual(
          ids,
          [...ids].sort((left, right) => left - right),
        );
        const path = `/api/v2/output-actions/${ids[0]}`;
        const { value } = (await request(server).get(path).expect(200)).body.content.data;

        await request(server).patch(path).send({ value }).expect(200);

        assert.deepEqual(await listIdsAsync(), ids);
      });

      it("should return 200 and all output actions by automationID", async () => {
        const response = await request(server)
          .get("/api/v2/output-actions?automationId=2")
          .expect(200);
        const content = response.body["content"];
        validateMiddlewareValues(response);
        assert.lengthOf(content.data, 3);
        assert.containsAllKeys(content.data[0], [
          "id",
          "automationId",
          "outputId",
          "value",
          "precedence",
        ]);
        assert.containsAllKeys(content.data[1], [
          "id",
          "automationId",
          "outputId",
          "value",
          "precedence",
        ]);
        assert.containsAllKeys(content.data[2], [
          "id",
          "automationId",
          "outputId",
          "value",
          "precedence",
        ]);
      });

      it("should return 200 and a single output action", async () => {
        const response = await request(server).get("/api/v2/output-actions/1").expect(200);
        const content = response.body["content"];
        validateMiddlewareValues(response);
        assert.containsAllKeys(content.data, [
          "id",
          "automationId",
          "outputId",
          "value",
          "precedence",
        ]);
      });
    });

    describe("Create, Delete", async () => {
      let createdActionId: number;

      describe("POST", async () => {
        it("should return 201", async () => {
          assert.lengthOf(await app.get("sprootDB").automations.actions.output.getAllAsync(), 5);
          const response = await request(server)
            .post("/api/v2/output-actions")
            .send({
              automationId: 1,
              outputId: 1,
              value: 100,
              precedence: "High",
            })
            .expect(201);
          createdActionId = response.body["content"]["data"]["id"];
          assert.lengthOf(await app.get("sprootDB").automations.actions.output.getAllAsync(), 6);
        });
      });

      describe("DELETE", async () => {
        it("should return 200", async () => {
          assert.lengthOf(await app.get("sprootDB").automations.actions.output.getAllAsync(), 6);
          await request(server).delete(`/api/v2/output-actions/${createdActionId}`).expect(200);
          assert.lengthOf(await app.get("sprootDB").automations.actions.output.getAllAsync(), 5);
        });
      });
    });
  });

  describe("Output Action Curves", async () => {
    const curveAt = (level: number) => ({
      input: "timeOfDay",
      points: [
        { time: "06:00", level, transition: "step" },
        { time: "18:00", level, transition: "step" },
      ],
    });
    let automationId: number;

    beforeEach(async () => {
      const automation = await request(server)
        .post("/api/v2/automations")
        .send({ name: "Curves", operator: "or" })
        .expect(201);
      automationId = automation.body.content.data.id;
    });

    afterEach(async () => {
      await request(server).delete(`/api/v2/automations/${automationId}`).expect(200);
    });

    const createActionAsync = async (action: object): Promise<number> => {
      const response = await request(server)
        .post("/api/v2/output-actions")
        .send({ automationId, outputId: 5, precedence: "Emergency", ...action })
        .expect(201);
      return response.body.content.data.id;
    };

    const waitForValueAsync = async (expected: number | (() => number)) => {
      const automationService = app.get(DI_KEYS.AutomationService) as AutomationService;
      for (let attempt = 0; attempt < 30; attempt++) {
        await automationService.evaluateAllAutomationsAsync(new Date());
        const value = typeof expected === "number" ? expected : expected();
        const output = await request(server).get("/api/v2/outputs/5").expect(200);
        if (output.body.content.data[0].state.automatic.value === value) {
          return;
        }
        await delayAsync(100);
      }
      assert.fail(`Output did not reach ${typeof expected === "number" ? expected : expected()}`);
    };

    it("drives the output with a curve, and with the new level after an update", async () => {
      const actionId = await createActionAsync({ curve: curveAt(37) });
      await request(server)
        .post(`/api/v2/automations/${automationId}/conditions/time`)
        .send({ groupType: "allOf", startTime: null, endTime: null })
        .expect(201);

      await waitForValueAsync(37);
      await request(server)
        .patch(`/api/v2/output-actions/${actionId}`)
        .send({ curve: curveAt(12) })
        .expect(200);
      await waitForValueAsync(12);
    });

    it("stores a curve, and replaces it with a value and back", async () => {
      const actionId = await createActionAsync({ curve: curveAt(20) });
      const readAsync = async () =>
        (await request(server).get(`/api/v2/output-actions/${actionId}`).expect(200)).body.content
          .data;
      assert.deepInclude(await readAsync(), { value: null, curve: curveAt(20) });

      const response = await request(server)
        .patch(`/api/v2/output-actions/${actionId}`)
        .send({ value: 55, precedence: "High" })
        .expect(200);
      validateMiddlewareValues(response);
      assert.deepInclude(await readAsync(), { value: 55, curve: null, precedence: "High" });

      await request(server)
        .patch(`/api/v2/output-actions/${actionId}`)
        .send({ curve: curveAt(30) })
        .expect(200);
      assert.deepInclude(await readAsync(), {
        value: null,
        curve: curveAt(30),
        precedence: "High",
      });
    });

    it("refuses a value with a fraction, and keeps the saved one", async () => {
      const actionId = await createActionAsync({ value: 40 });
      const path = `/api/v2/output-actions/${actionId}`;
      for (const pending of [
        request(server).patch(path),
        request(server).post("/api/v2/output-actions"),
      ]) {
        const response = await pending.send({ automationId, outputId: 5, value: 30.9 }).expect(400);
        validateMiddlewareValues(response);
        assert.deepEqual(response.body.error.details, ["value must be a whole number"]);
      }
      const saved = await request(server).get(path).expect(200);
      assert.equal(saved.body.content.data.value, 40);
    });

    it("stores a value sent with a null curve", async () => {
      const actionId = await createActionAsync({ value: 40, curve: null });
      const response = await request(server)
        .patch(`/api/v2/output-actions/${actionId}`)
        .send({ value: 55, curve: null })
        .expect(200);
      assert.deepInclude(response.body.content.data, { value: 55, curve: null });
    });

    it("limits the output to the action's range", async () => {
      await createActionAsync({
        curve: curveAt(80),
        range: { minimum: 10, maximum: 60, fit: "scale" },
      });
      await request(server)
        .post(`/api/v2/automations/${automationId}/conditions/time`)
        .send({ groupType: "allOf", startTime: null, endTime: null })
        .expect(201);

      await waitForValueAsync(50);
    });

    it("follows solar points once there is a location", async () => {
      const curve = {
        input: "timeOfDay",
        points: [
          { time: "sunrise", offsetSeconds: -1800, level: 43, transition: "step" },
          { time: "solarNoon", level: 43, transition: "step" },
        ],
      };
      const setLocationAsync = (latitude: string | null, longitude: string | null) =>
        request(server)
          .patch("/api/v2/settings")
          .send({ "system.latitude": latitude, "system.longitude": longitude })
          .expect(200);
      const automationService = app.get(DI_KEYS.AutomationService) as AutomationService;

      await setLocationAsync(null, null);
      const refused = await request(server)
        .post("/api/v2/output-actions")
        .send({ automationId, outputId: 5, precedence: "Emergency", curve })
        .expect(400);
      assert.deepEqual(refused.body.error.details, [
        "Solar/lunar points require system.latitude and system.longitude to be configured.",
      ]);

      await setLocationAsync("40.7128", "-74.0060");
      for (let i = 0; i < 30 && !automationService.timeExpressionResolver.hasCoordinates; i++) {
        await delayAsync(100);
      }
      const actionId = await createActionAsync({ curve });
      const stored = await request(server).get(`/api/v2/output-actions/${actionId}`).expect(200);
      assert.deepEqual(stored.body.content.data.curve, curve);
      await request(server)
        .post(`/api/v2/automations/${automationId}/conditions/time`)
        .send({ groupType: "allOf", startTime: null, endTime: null })
        .expect(201);
      await waitForValueAsync(43);
      await setLocationAsync(null, null);
    });

    it("stores a range, keeps it when it is left out, and removes it with null", async () => {
      const range = { minimum: 10, maximum: 60, fit: "clamp", belowMinimum: "off" };
      const actionId = await createActionAsync({ curve: curveAt(20), range });
      const updateAsync = async (changes: object) => {
        await request(server).patch(`/api/v2/output-actions/${actionId}`).send(changes).expect(200);
        const response = await request(server)
          .get(`/api/v2/output-actions/${actionId}`)
          .expect(200);
        return response.body.content.data;
      };

      assert.deepInclude(await updateAsync({ curve: curveAt(30) }), { curve: curveAt(30), range });
      assert.deepInclude(await updateAsync({ range: { maximum: 40 } }), {
        curve: curveAt(30),
        range: { minimum: 0, maximum: 40, fit: "clamp", belowMinimum: "hold" },
      });
      assert.deepInclude(await updateAsync({ range: null }), {
        curve: curveAt(30),
        range: null,
      });
    });

    it("drives the output with a repeating curve", async () => {
      const curve: CycleCurve = {
        input: "cycle",
        everySeconds: 86400,
        points: [
          { atSeconds: 0, level: 20, transition: "linear" },
          { atSeconds: 43200, level: 90, transition: "linear" },
        ],
      };
      const actionId = await createActionAsync({ curve });
      await request(server)
        .post(`/api/v2/automations/${automationId}/conditions/time`)
        .send({ groupType: "allOf", startTime: null, endTime: null })
        .expect(201);

      const action = await request(server).get(`/api/v2/output-actions/${actionId}`).expect(200);
      assert.deepEqual(action.body.content.data.curve, curve);
      await waitForValueAsync(() => evaluateOutputCurve(curve, new Date()));
    });

    it("drives the output with the sun", async () => {
      const curve: SunCurve = {
        input: "sun",
        latitude: 80,
        date: "06-21",
        noon: "12:00",
        fullSun: "day",
      };
      const actionId = await createActionAsync({ curve });
      await request(server)
        .post(`/api/v2/automations/${automationId}/conditions/time`)
        .send({ groupType: "allOf", startTime: null, endTime: null })
        .expect(201);

      const action = await request(server).get(`/api/v2/output-actions/${actionId}`).expect(200);
      assert.deepEqual(action.body.content.data.curve, curve);
      await waitForValueAsync(() => evaluateOutputCurve(curve, new Date()));
    });

    describe("following a sensor", () => {
      const curve: SensorCurve = {
        input: "sensor",
        sensorId: 4,
        readingType: ReadingType.voltage,
        points: [
          { reading: 1, level: 0, transition: "linear" },
          { reading: 3, level: 100, transition: "linear" },
        ],
        fallbackLevel: 12,
      };

      it("drives the output with the reading, and with the fallback level when it is old", async () => {
        const sensor = (app.get(DI_KEYS.SensorList) as SensorList).sensors[4]!;
        const { lastReading, lastReadingTime } = sensor;
        try {
          sensor.lastReading = { ...lastReading, [ReadingType.voltage]: 2.5 };
          sensor.lastReadingTime = new Date();
          const actionId = await createActionAsync({ curve });
          await request(server)
            .post(`/api/v2/automations/${automationId}/conditions/time`)
            .send({ groupType: "allOf", startTime: null, endTime: null })
            .expect(201);

          const action = await request(server)
            .get(`/api/v2/output-actions/${actionId}`)
            .expect(200);
          assert.deepEqual(action.body.content.data.curve, curve);
          await waitForValueAsync(75);

          sensor.lastReadingTime = new Date(Date.now() - 10 * 60 * 1000);
          await waitForValueAsync(12);
        } finally {
          sensor.lastReading = lastReading;
          sensor.lastReadingTime = lastReadingTime;
        }
      });

      it("rejects a sensor that does not exist or measures something else", async () => {
        const actionId = await createActionAsync({ curve });
        for (const [changes, detail] of [
          [{ sensorId: 2000000 }, "Curve sensor 2000000 not found."],
          [{ readingType: ReadingType.humidity }, "Curve sensor 4 does not measure humidity."],
          [
            { points: [curve.points[0], curve.points[0]] },
            "Curve point 2: another point is already at 1.",
          ],
        ] as const) {
          const body = { curve: { ...curve, ...changes } };
          const created = await request(server)
            .post("/api/v2/output-actions")
            .send({ automationId, outputId: 5, precedence: "Normal", ...body })
            .expect(400);
          assert.deepEqual(created.body.error.details, [detail]);
          const updated = await request(server)
            .patch(`/api/v2/output-actions/${actionId}`)
            .send(body)
            .expect(400);
          assert.deepEqual(updated.body.error.details, [detail]);
        }
      });
    });

    it("rejects a sun curve that is invalid, or needs a location when there is none", async () => {
      const curve = { input: "sun", latitude: 45, fullSun: "year" };
      for (const [changes, details] of [
        [{ date: "02-30" }, "Curve date must be MM-DD, or null to follow the calendar."],
        [{}, "Solar/lunar points require system.latitude and system.longitude to be configured."],
      ] as const) {
        const response = await request(server)
          .post("/api/v2/output-actions")
          .send({
            automationId,
            outputId: 5,
            precedence: "Normal",
            curve: { ...curve, ...changes },
          })
          .expect(400);
        assert.include(response.body.error.details, details);
      }
    });

    it("rejects a repeating curve with a point after its end", async () => {
      const curve = {
        input: "cycle",
        everySeconds: 60,
        points: [
          { atSeconds: 0, level: 20, transition: "step" },
          { atSeconds: 60, level: 90, transition: "step" },
        ],
      };
      const response = await request(server)
        .post("/api/v2/output-actions")
        .send({ automationId, outputId: 5, precedence: "Normal", curve })
        .expect(400);
      assert.deepEqual(response.body.error.details, [
        "Curve point 2: atSeconds must be a whole number from 0 to 59.",
      ]);
    });

    it("varies the output as the action's seed and the time decide", async () => {
      const variation = { seed: 7, drift: { amount: 40, everyMinutes: 1440 } };
      await createActionAsync({ value: 50, variation });
      await request(server)
        .post(`/api/v2/automations/${automationId}/conditions/time`)
        .send({ groupType: "allOf", startTime: null, endTime: null })
        .expect(201);

      await waitForValueAsync(() => applyOutputVariation(50, variation, new Date()));
    });

    it("stores a variation, keeps it when it is left out, and removes it with null", async () => {
      const variation = {
        seed: 7,
        drift: { amount: 10, everyMinutes: 30 },
        events: { change: -60, everyMinutes: 60, minMinutes: 5, maxMinutes: 15 },
      };
      const actionId = await createActionAsync({ curve: curveAt(20), variation });
      const updateAsync = async (changes: object) => {
        await request(server).patch(`/api/v2/output-actions/${actionId}`).send(changes).expect(200);
        const response = await request(server)
          .get(`/api/v2/output-actions/${actionId}`)
          .expect(200);
        return response.body.content.data.variation;
      };

      assert.deepEqual(await updateAsync({ value: 30 }), variation);
      const { seed, ...unseeded } = await updateAsync({ variation: { drift: variation.drift } });
      assert.deepEqual(unseeded, { drift: variation.drift });
      assert.isNumber(seed);
      assert.isNull(await updateAsync({ variation: null }));
    });

    it("rejects an invalid variation on create and update", async () => {
      const actionId = await createActionAsync({ value: 10 });
      const variation = {
        events: { change: -60, everyMinutes: 10, minMinutes: 5, maxMinutes: 15 },
      };
      const responses = [
        await request(server)
          .post("/api/v2/output-actions")
          .send({ automationId, outputId: 5, precedence: "Normal", value: 10, variation })
          .expect(400),
        await request(server)
          .patch(`/api/v2/output-actions/${actionId}`)
          .send({ variation })
          .expect(400),
      ];
      for (const response of responses) {
        assert.deepEqual(response.body.error.details, [
          "Variation events maxMinutes cannot be above everyMinutes.",
        ]);
      }
    });

    it("rejects an invalid range on create and update", async () => {
      const actionId = await createActionAsync({ value: 10 });
      const range = { minimum: 70, maximum: 60 };
      const responses = [
        await request(server)
          .post("/api/v2/output-actions")
          .send({ automationId, outputId: 5, precedence: "Normal", value: 10, range })
          .expect(400),
        await request(server)
          .patch(`/api/v2/output-actions/${actionId}`)
          .send({ range })
          .expect(400),
      ];
      for (const response of responses) {
        assert.deepEqual(response.body.error.details, [
          "Range minimum cannot be above its maximum.",
        ]);
      }
    });

    it("rejects invalid levels on create and update", async () => {
      const actionId = await createActionAsync({ value: 10 });
      const duplicateTime = curveAt(10);
      duplicateTime.points[1]!.time = "06:00";

      for (const [level, detail] of [
        [{ value: 5, curve: curveAt(5) }, "Provide either a value or a curve, not both."],
        [{ curve: duplicateTime }, "Curve point 2: another point is already at 06:00."],
      ] as const) {
        const created = await request(server)
          .post("/api/v2/output-actions")
          .send({ automationId, outputId: 5, precedence: "Normal", ...level })
          .expect(400);
        assert.deepEqual(created.body.error.details, [detail]);
        const updated = await request(server)
          .patch(`/api/v2/output-actions/${actionId}`)
          .send(level)
          .expect(400);
        assert.deepEqual(updated.body.error.details, [detail]);
      }

      await request(server)
        .patch(`/api/v2/output-actions/${actionId}`)
        .send({ curve: { input: "timeOfDay", points: [] } })
        .expect(400);
      await request(server).patch(`/api/v2/output-actions/${actionId}`).send({}).expect(400);
    });

    it("returns 404 when updating an action that does not exist", async () => {
      const response = await request(server)
        .patch("/api/v2/output-actions/999999")
        .send({ value: 5 })
        .expect(404);
      assert.deepEqual(response.body.error.details, ["OutputAction with Id 999999 not found."]);
    });
  });

  describe("Notification Action Routes", async () => {
    describe("GET", async () => {
      it("should return 200 and all notifications", async () => {
        const response = await request(server).get("/api/v2/notification-actions").expect(200);
        const content = response.body["content"];
        validateMiddlewareValues(response);
        assert.lengthOf(content.data, 3);
        for (let i = 0; i < content.data.length; i++) {
          assert.containsAllKeys(content.data[i], ["id", "automationId", "subject", "content"]);
        }
      });

      it("should return 200 and all notifications by automationID", async () => {
        const response = await request(server)
          .get("/api/v2/notification-actions?automationId=1")
          .expect(200);
        const content = response.body["content"];
        validateMiddlewareValues(response);
        assert.lengthOf(content.data, 2);
        assert.containsAllKeys(content.data[0], ["id", "automationId", "subject", "content"]);
        assert.containsAllKeys(content.data[1], ["id", "automationId", "subject", "content"]);
      });

      it("should return 200 and a single notification", async () => {
        const response = await request(server).get("/api/v2/notification-actions/1").expect(200);
        const content = response.body["content"];
        validateMiddlewareValues(response);
        assert.containsAllKeys(content.data, ["id", "automationId", "subject", "content"]);
        assert.equal(content.data.subject, "Test Notification 1");
        assert.equal(content.data.content, "Test Content 1");
      });
    });

    describe("Create, Delete", async () => {
      let createdNotificationActionId: number;

      describe("POST", async () => {
        it("should return 201", async () => {
          assert.lengthOf(
            await app.get("sprootDB").automations.actions.notification.getAllAsync(),
            3,
          );
          const response = await request(server)
            .post("/api/v2/notification-actions")
            .send({
              automationId: 1,
              subject: "New Test Notification",
              content: "New Test Content",
            })
            .expect(201);
          createdNotificationActionId = response.body.content.data.id;
          assert.lengthOf(
            await app.get("sprootDB").automations.actions.notification.getAllAsync(),
            4,
          );
        });
      });

      describe("DELETE", async () => {
        it("should return 200", async () => {
          assert.lengthOf(
            await app.get("sprootDB").automations.actions.notification.getAllAsync(),
            4,
          );
          await request(server)
            .delete(`/api/v2/notification-actions/${createdNotificationActionId}`)
            .expect(200);
          assert.lengthOf(
            await app.get("sprootDB").automations.actions.notification.getAllAsync(),
            3,
          );
        });
      });
    });
  });

  describe("Active Notification Routes", async () => {
    let automationId: number | undefined;

    afterEach(async () => {
      if (automationId != null) {
        await request(server).delete(`/api/v2/automations/${automationId}`).expect(200);
        automationId = undefined;
      }
    });

    it("includes each condition's observed value and when it was read", async () => {
      const automationResponse = await request(server)
        .post("/api/v2/automations")
        .send({ name: "Observed Values", operator: "and" })
        .expect(201);
      automationId = automationResponse.body.content.data.id as number;
      const actionResponse = await request(server)
        .post("/api/v2/notification-actions")
        .send({ automationId, subject: "Observed", content: "Observed values" })
        .expect(201);
      const actionId = actionResponse.body.content.data.id as number;
      await request(server)
        .post(`/api/v2/automations/${automationId}/conditions/output`)
        .send({ groupType: "allOf", operator: "greaterOrEqual", comparisonValue: 0, outputId: 1 })
        .expect(201);
      const automationService: AutomationService = app.get(DI_KEYS.AutomationService);
      const evaluatedAt = new Date();
      await automationService.evaluateAllAutomationsAsync(evaluatedAt);
      await (
        app.get(DI_KEYS.NotificationEpisodeTracker) as NotificationEpisodeTracker
      ).whenIdleAsync();

      const response = await request(server).get("/api/v2/notification-actions/active").expect(200);
      validateMiddlewareValues(response);

      const notification = response.body.content.data.notifications.find(
        (candidate: { notificationId: number }) => candidate.notificationId === actionId,
      );
      assert.exists(notification);
      const [evaluation] = notification.payload.conditions.allOf;
      assert.equal(evaluation.condition.kind, "output");
      assert.isTrue(evaluation.result);
      assert.isNumber(evaluation.observedValue);
      assert.isString(evaluation.observedAt);
      assert.isAtLeast(Date.parse(evaluation.observedAt), evaluatedAt.getTime());
    });

    it("describes every kind of condition, in the app and in the episode", async () => {
      const automationResponse = await request(server)
        .post("/api/v2/automations")
        .send({ name: "Every Condition", operator: "and" })
        .expect(201);
      automationId = automationResponse.body.content.data.id as number;
      const conditions = {
        sensor: {
          sensorId: 1,
          readingType: "temperature",
          operator: "greater",
          comparisonValue: 0,
        },
        output: { outputId: 1, operator: "greaterOrEqual", comparisonValue: 0 },
        time: { startTime: "08:00", endTime: "20:00" },
        weekday: { weekdays: 127 },
        month: { months: 4095 },
        "date-range": { startMonth: 1, startDate: 1, endMonth: 12, endDate: 31 },
      };
      for (const [type, condition] of Object.entries(conditions)) {
        await request(server)
          .post(`/api/v2/automations/${automationId}/conditions/${type}`)
          .send({ groupType: "anyOf", ...condition })
          .expect(201);
      }
      const actionResponse = await request(server)
        .post("/api/v2/notification-actions")
        .send({ automationId, subject: "Every condition", content: "Every condition" })
        .expect(201);
      const actionId = actionResponse.body.content.data.id as number;
      await (app.get(DI_KEYS.AutomationService) as AutomationService).evaluateAllAutomationsAsync(
        new Date(),
      );
      await (
        app.get(DI_KEYS.NotificationEpisodeTracker) as NotificationEpisodeTracker
      ).whenIdleAsync();

      const activeResponse = await request(server)
        .get("/api/v2/notification-actions/active")
        .expect(200);
      const episodeResponse = await request(server)
        .get(`/api/v2/notification-episodes?notificationActionId=${actionId}`)
        .expect(200);

      const active = activeResponse.body.content.data.notifications.find(
        (candidate: { notificationId: number }) => candidate.notificationId === actionId,
      );
      const [episode] = episodeResponse.body.content.data;
      for (const { anyOf } of [active.payload.conditions, episode.triggerConditions]) {
        assert.sameMembers(
          anyOf.map((evaluation: { condition: { kind: string } }) => evaluation.condition.kind),
          ["sensor", "output", "time", "weekday", "month", "dateRange"],
        );
      }
    });

    it("includes the offsets of time conditions, in the app and in the episode", async () => {
      await request(server)
        .patch("/api/v2/settings")
        .send({ "system.latitude": "40.7128", "system.longitude": "-74.0060" })
        .expect(200);
      const automationResponse = await request(server)
        .post("/api/v2/automations")
        .send({ name: "Time Offsets", operator: "or" })
        .expect(201);
      automationId = automationResponse.body.content.data.id as number;
      await request(server)
        .post(`/api/v2/automations/${automationId}/conditions/weekday`)
        .send({ groupType: "anyOf", weekdays: 127 })
        .expect(201);
      const windows = [
        {
          startTime: "sunrise",
          startOffsetSeconds: -3600,
          endTime: "sunset",
          endOffsetSeconds: 1800,
        },
        { startTime: "dawn", startOffsetSeconds: null, endTime: "dusk", endOffsetSeconds: null },
      ];
      for (const window of windows) {
        await request(server)
          .post(`/api/v2/automations/${automationId}/conditions/time`)
          .send({ groupType: "anyOf", ...window })
          .expect(201);
      }
      const actionResponse = await request(server)
        .post("/api/v2/notification-actions")
        .send({ automationId, subject: "Time offsets", content: "Time offsets" })
        .expect(201);
      const actionId = actionResponse.body.content.data.id as number;
      await (app.get(DI_KEYS.AutomationService) as AutomationService).evaluateAllAutomationsAsync(
        new Date(),
      );
      await (
        app.get(DI_KEYS.NotificationEpisodeTracker) as NotificationEpisodeTracker
      ).whenIdleAsync();

      const activeResponse = await request(server)
        .get("/api/v2/notification-actions/active")
        .expect(200);
      const episodeResponse = await request(server)
        .get(`/api/v2/notification-episodes?notificationActionId=${actionId}`)
        .expect(200);

      const active = activeResponse.body.content.data.notifications.find(
        (candidate: { notificationId: number }) => candidate.notificationId === actionId,
      );
      const [episode] = episodeResponse.body.content.data;
      for (const { anyOf } of [active.payload.conditions, episode.triggerConditions]) {
        const times = anyOf
          .map((evaluation: { condition: { kind: string } }) => evaluation.condition)
          .filter((condition: { kind: string }) => condition.kind === "time");
        assert.lengthOf(times, windows.length);
        windows.forEach((window, index) => assert.deepInclude(times[index], window));
      }
    });

    it("returns an episode whose time conditions were saved without offsets", async () => {
      const automationResponse = await request(server)
        .post("/api/v2/automations")
        .send({ name: "Saved Without Offsets", operator: "or" })
        .expect(201);
      automationId = automationResponse.body.content.data.id as number;
      const actionResponse = await request(server)
        .post("/api/v2/notification-actions")
        .send({ automationId, subject: "Saved", content: "Saved" })
        .expect(201);
      const actionId = actionResponse.body.content.data.id as number;
      const conditions: IConditionEvaluations = {
        allOf: [
          {
            condition: { kind: "time", id: 1, startTime: "sunrise", endTime: "sunset" },
            result: true,
            observedValue: null,
            observedAt: null,
          },
        ],
        anyOf: [],
        oneOf: [],
      };
      const episodes = (app.get(DI_KEYS.SprootDB) as ISprootDB).notificationEpisodes;
      const episodeId = await episodes.openAsync(actionId, new Date(), conditions, null);
      await episodes.closeAsync(episodeId, new Date(), conditions, "resolved");

      const response = await request(server)
        .get(`/api/v2/notification-episodes?notificationActionId=${actionId}`)
        .expect(200);

      const [episode] = response.body.content.data;
      for (const { allOf } of [episode.triggerConditions, episode.resolveConditions]) {
        assert.deepInclude(allOf[0].condition, {
          startTime: "sunrise",
          startOffsetSeconds: null,
          endTime: "sunset",
          endOffsetSeconds: null,
        });
      }
    });

    it("opens an episode when the automation triggers and resolves it when it clears", async () => {
      const automationResponse = await request(server)
        .post("/api/v2/automations")
        .send({ name: "Episodes", operator: "and" })
        .expect(201);
      automationId = automationResponse.body.content.data.id as number;
      const actionResponse = await request(server)
        .post("/api/v2/notification-actions")
        .send({
          automationId,
          subject: "Episode",
          content: "Episode",
          resolveDelaySeconds: 0,
          cooldownSeconds: 0,
        })
        .expect(201);
      const actionId = actionResponse.body.content.data.id as number;
      const beforeTrigger = Date.now();
      await request(server)
        .post(`/api/v2/automations/${automationId}/conditions/output`)
        .send({ groupType: "allOf", operator: "greaterOrEqual", comparisonValue: 0, outputId: 1 })
        .expect(201);
      const automationService: AutomationService = app.get(DI_KEYS.AutomationService);
      await automationService.evaluateAllAutomationsAsync(new Date());
      await (
        app.get(DI_KEYS.NotificationEpisodeTracker) as NotificationEpisodeTracker
      ).whenIdleAsync();
      const afterTrigger = Date.now();

      const openResponse = await request(server)
        .get(`/api/v2/notification-episodes?notificationActionId=${actionId}&open=true`)
        .expect(200);
      validateMiddlewareValues(openResponse);
      const [episode] = openResponse.body.content.data;
      assert.exists(episode);
      assert.isAtLeast(Date.parse(episode.triggeredAt), beforeTrigger);
      assert.isAtMost(Date.parse(episode.triggeredAt), afterTrigger);
      assert.equal(episode.notifiedAt, episode.triggeredAt);
      assert.equal(episode.triggerConditions.allOf[0].condition.kind, "output");
      assert.isNull(episode.resolvedAt);

      const activeResponse = await request(server)
        .get("/api/v2/notification-actions/active")
        .expect(200);
      const active = activeResponse.body.content.data.notifications.find(
        (candidate: { notificationId: number }) => candidate.notificationId === actionId,
      );
      assert.deepEqual(active.episode, {
        id: episode.id,
        triggeredAt: episode.triggeredAt,
        unknownSince: null,
      });

      const conditionId = (
        await app.get("sprootDB").automations.conditions.output.getAsync(automationId)
      )[0].id;
      const beforeResolve = Date.now();
      await request(server)
        .delete(`/api/v2/automations/${automationId}/conditions/output/${conditionId}`)
        .expect(200);
      await automationService.evaluateAllAutomationsAsync(new Date());
      await (
        app.get(DI_KEYS.NotificationEpisodeTracker) as NotificationEpisodeTracker
      ).whenIdleAsync();
      const afterResolve = Date.now();

      const closedResponse = await request(server)
        .get(`/api/v2/notification-episodes?notificationActionId=${actionId}`)
        .expect(200);
      assert.lengthOf(closedResponse.body.content.data, 1);
      const [closed] = closedResponse.body.content.data;
      assert.equal(closed.id, episode.id);
      assert.equal(closed.endReason, "resolved");
      assert.isAtLeast(Date.parse(closed.resolvedAt), beforeResolve);
      assert.isAtMost(Date.parse(closed.resolvedAt), afterResolve);
    });

    it("lists a notification in the app from the end of its trigger delay until it resolves", async () => {
      const automationResponse = await request(server)
        .post("/api/v2/automations")
        .send({ name: "Bell Timing", operator: "and" })
        .expect(201);
      automationId = automationResponse.body.content.data.id as number;
      const actionResponse = await request(server)
        .post("/api/v2/notification-actions")
        .send({
          automationId,
          subject: "Bell for {{automation.name}}",
          content: "State is {{state}}",
          triggerDelaySeconds: 1,
          resolveDelaySeconds: 1,
          cooldownSeconds: 0,
        })
        .expect(201);
      const actionId = actionResponse.body.content.data.id as number;
      await request(server)
        .post(`/api/v2/automations/${automationId}/conditions/output`)
        .send({ groupType: "allOf", operator: "greaterOrEqual", comparisonValue: 0, outputId: 1 })
        .expect(201);
      const automationService: AutomationService = app.get(DI_KEYS.AutomationService);
      const tracker = app.get(DI_KEYS.NotificationEpisodeTracker) as NotificationEpisodeTracker;
      const evaluateAsync = async () => {
        await automationService.evaluateAllAutomationsAsync(new Date());
        await tracker.whenIdleAsync();
      };
      const getListedAsync = async () => {
        const response = await request(server)
          .get("/api/v2/notification-actions/active")
          .expect(200);
        validateMiddlewareValues(response);
        return response.body.content.data.notifications.find(
          (candidate: { notificationId: number }) => candidate.notificationId === actionId,
        );
      };
      const waitPastDelayAsync = () => new Promise((resolve) => setTimeout(resolve, 1100));

      await evaluateAsync();
      assert.notExists(await getListedAsync());

      await waitPastDelayAsync();
      await evaluateAsync();
      const triggered = await getListedAsync();
      assert.equal(triggered.subject, "Bell for Bell Timing");
      assert.equal(triggered.content, "State is triggered");
      assert.isTrue(triggered.conditionsMet);
      assert.isNumber(triggered.episode.id);

      const conditionId = (
        await app.get("sprootDB").automations.conditions.output.getAsync(automationId)
      )[0].id;
      await request(server)
        .delete(`/api/v2/automations/${automationId}/conditions/output/${conditionId}`)
        .expect(200);
      await evaluateAsync();
      const clearing = await getListedAsync();
      assert.equal(clearing.episode.id, triggered.episode.id);
      assert.isFalse(clearing.conditionsMet);

      await waitPastDelayAsync();
      await evaluateAsync();
      assert.notExists(await getListedAsync());
    });
  });

  describe("Notification Action Settings", async () => {
    let actionId: number | undefined;

    afterEach(async () => {
      if (actionId != null) {
        await request(server).delete(`/api/v2/notification-actions/${actionId}`).expect(200);
        actionId = undefined;
      }
    });

    it("creates an action with defaults for the settings it leaves out", async () => {
      const response = await request(server)
        .post("/api/v2/notification-actions")
        .send({ automationId: 1, subject: "Frost", content: "Frost", severity: "failure" })
        .expect(201);
      validateMiddlewareValues(response);
      actionId = response.body.content.data.id;
      assert.deepEqual(response.body.content.data, {
        id: actionId,
        automationId: 1,
        subject: "Frost",
        content: "Frost",
        resolveContent: null,
        severity: "failure",
        notifyOnResolve: true,
        triggerDelaySeconds: 0,
        resolveDelaySeconds: 60,
        cooldownSeconds: 300,
        renotifySeconds: null,
        destinationIds: [],
      });
    });

    it("rejects invalid settings on create", async () => {
      const response = await request(server)
        .post("/api/v2/notification-actions")
        .send({ automationId: 1, subject: "Frost", content: "Frost", cooldownSeconds: -5 })
        .expect(400);
      assert.deepEqual(response.body.error.details, ["cooldownSeconds must be at least 0"]);
    });

    it("updates the settings given and keeps the rest", async () => {
      const created = await request(server)
        .post("/api/v2/notification-actions")
        .send({ automationId: 1, subject: "Frost", content: "Frost" })
        .expect(201);
      actionId = created.body.content.data.id;

      const response = await request(server)
        .patch(`/api/v2/notification-actions/${actionId}`)
        .send({ subject: "Hard frost", renotifySeconds: 3600, notifyOnResolve: false })
        .expect(200);
      validateMiddlewareValues(response);
      assert.deepInclude(response.body.content.data, {
        id: actionId,
        subject: "Hard frost",
        content: "Frost",
        renotifySeconds: 3600,
        notifyOnResolve: false,
        cooldownSeconds: 300,
      });

      const fetched = await request(server)
        .get(`/api/v2/notification-actions/${actionId}`)
        .expect(200);
      assert.deepEqual(fetched.body.content.data, response.body.content.data);
    });

    it("rejects invalid updates", async () => {
      const invalidId = await request(server)
        .patch("/api/v2/notification-actions/abc")
        .send({ subject: "x" })
        .expect(400);
      assert.deepEqual(invalidId.body.error.details, [
        "notificationActionId must be a whole number",
      ]);

      const invalidField = await request(server)
        .patch("/api/v2/notification-actions/1")
        .send({ renotifySeconds: 10 })
        .expect(400);
      assert.deepEqual(invalidField.body.error.details, ["renotifySeconds must be at least 60"]);
    });

    it("stores and clears a resolve template", async () => {
      const created = await request(server)
        .post("/api/v2/notification-actions")
        .send({ automationId: 1, subject: "Frost", content: "Frost", resolveContent: "Warm again" })
        .expect(201);
      actionId = created.body.content.data.id;
      assert.equal(created.body.content.data.resolveContent, "Warm again");

      const cleared = await request(server)
        .patch(`/api/v2/notification-actions/${actionId}`)
        .send({ resolveContent: null })
        .expect(200);
      assert.isNull(cleared.body.content.data.resolveContent);

      const rejected = await request(server)
        .patch(`/api/v2/notification-actions/${actionId}`)
        .send({ resolveContent: "" })
        .expect(400);
      assert.lengthOf(rejected.body.error.details, 1);
    });

    it("returns 404 when updating a missing action", async () => {
      const response = await request(server)
        .patch("/api/v2/notification-actions/2000000")
        .send({ subject: "x" })
        .expect(404);
      assert.deepEqual(response.body.error.details, [
        "Notification action with Id 2000000 not found.",
      ]);
    });
  });

  describe("Notification Message Preview", async () => {
    let automationId: number | undefined;

    afterEach(async () => {
      if (automationId != null) {
        await request(server).delete(`/api/v2/automations/${automationId}`).expect(200);
        automationId = undefined;
      }
    });

    it("renders a preview against the automation's current evaluation", async () => {
      const automationResponse = await request(server)
        .post("/api/v2/automations")
        .send({ name: "Preview", operator: "and" })
        .expect(201);
      automationId = automationResponse.body.content.data.id as number;
      await request(server)
        .post(`/api/v2/automations/${automationId}/conditions/output`)
        .send({ groupType: "allOf", operator: "greaterOrEqual", comparisonValue: 0, outputId: 1 })
        .expect(201);
      const automationService: AutomationService = app.get(DI_KEYS.AutomationService);
      await automationService.evaluateAllAutomationsAsync(new Date());
      const conditionId = (
        await app.get("sprootDB").automations.conditions.output.getAsync(automationId)
      )[0].id;

      const response = await request(server)
        .post("/api/v2/notification-actions/render")
        .send({
          automationId,
          subject: "{{automation.name}}: {{state}}",
          content: `Output at {{condition:output:${conditionId}.value}}, {{sensor:2000000.temperature}}`,
        })
        .expect(200);
      validateMiddlewareValues(response);

      assert.equal(response.body.content.data.title, "Preview: triggered");
      assert.match(
        response.body.content.data.body,
        /^Output at (\d+(\.\d+)?%|on|off), \[missing sensor 2000000\]$/,
      );
      assert.deepEqual(response.body.content.data.missingPlaceholders, [
        "{{sensor:2000000.temperature}}",
      ]);
    });

    it("lists placeholders whose condition was deleted, before any evaluation", async () => {
      const automationResponse = await request(server)
        .post("/api/v2/automations")
        .send({ name: "Missing references", operator: "and" })
        .expect(201);
      automationId = automationResponse.body.content.data.id as number;
      const conditionResponse = await request(server)
        .post(`/api/v2/automations/${automationId}/conditions/time`)
        .send({ groupType: "allOf", startTime: "00:00", endTime: "23:59" })
        .expect(201);
      const conditionId = conditionResponse.body.content.data.id as number;
      const preview = {
        automationId,
        subject: "Check",
        content: `{{condition:time:${conditionId}.summary}}`,
        resolveContent: "{{output:2000000}}",
      };

      const before = await request(server)
        .post("/api/v2/notification-actions/render")
        .send(preview)
        .expect(200);
      assert.deepEqual(before.body.content.data.missingPlaceholders, ["{{output:2000000}}"]);

      await request(server)
        .delete(`/api/v2/automations/${automationId}/conditions/time/${conditionId}`)
        .expect(200);
      const after = await request(server)
        .post("/api/v2/notification-actions/render")
        .send(preview)
        .expect(200);
      validateMiddlewareValues(after);
      assert.deepEqual(after.body.content.data.missingPlaceholders, [
        `{{condition:time:${conditionId}.summary}}`,
        "{{output:2000000}}",
      ]);
    });

    it("lists each saved action's placeholders that refer to deleted items", async () => {
      const automationResponse = await request(server)
        .post("/api/v2/automations")
        .send({ name: "Saved missing references", operator: "and" })
        .expect(201);
      automationId = automationResponse.body.content.data.id as number;
      const conditionResponse = await request(server)
        .post(`/api/v2/automations/${automationId}/conditions/time`)
        .send({ groupType: "allOf", startTime: "00:00", endTime: "23:59" })
        .expect(201);
      const conditionId = conditionResponse.body.content.data.id as number;
      const actionResponse = await request(server)
        .post("/api/v2/notification-actions")
        .send({
          automationId,
          subject: "Check",
          content: `{{condition:time:${conditionId}.summary}}`,
          resolveContent: "{{output:2000000}}",
        })
        .expect(201);
      const actionId = actionResponse.body.content.data.id as number;
      await request(server)
        .delete(`/api/v2/automations/${automationId}/conditions/time/${conditionId}`)
        .expect(200);

      const response = await request(server)
        .get(`/api/v2/notification-actions/missing-placeholders?automationId=${automationId}`)
        .expect(200);
      validateMiddlewareValues(response);
      assert.deepEqual(response.body.content.data, [
        {
          notificationActionId: actionId,
          missingPlaceholders: [`{{condition:time:${conditionId}.summary}}`, "{{output:2000000}}"],
        },
      ]);

      await request(server)
        .get("/api/v2/notification-actions/missing-placeholders?automationId=x")
        .expect(400);
      await request(server)
        .get("/api/v2/notification-actions/missing-placeholders?automationId=2000000")
        .expect(404);
    });

    it("lists the placeholders for an automation's templates", async () => {
      const automationResponse = await request(server)
        .post("/api/v2/automations")
        .send({ name: "Placeholders", operator: "and" })
        .expect(201);
      automationId = automationResponse.body.content.data.id as number;
      await request(server)
        .post(`/api/v2/automations/${automationId}/conditions/output`)
        .send({ groupType: "allOf", operator: "greaterOrEqual", comparisonValue: 0, outputId: 1 })
        .expect(201);

      const response = await request(server)
        .get(`/api/v2/notification-actions/placeholders?automationId=${automationId}`)
        .expect(200);
      validateMiddlewareValues(response);

      const placeholders = response.body.content.data.map(
        (entry: { placeholder: string }) => entry.placeholder,
      );
      assert.include(placeholders, "{{conditions}}");
      assert.isTrue(
        placeholders.some((placeholder: string) =>
          /^\{\{condition:output:\d+\.summary\}\}$/.test(placeholder),
        ),
      );
      assert.isTrue(
        placeholders.some((placeholder: string) => placeholder.startsWith("{{output:")),
      );

      await request(server)
        .get("/api/v2/notification-actions/placeholders?automationId=2000000")
        .expect(404);
    });

    it("previews a resolve with the default message", async () => {
      const response = await request(server)
        .post("/api/v2/notification-actions/render")
        .send({ automationId: 1, subject: "Frost", content: "Frost", kind: "resolved" })
        .expect(200);

      assert.equal(response.body.content.data.title, "Resolved: Frost");
      assert.match(response.body.content.data.body, /^Resolved at .+, after 0s\./);
    });

    it("rejects a preview without content, or for a missing automation", async () => {
      const invalid = await request(server)
        .post("/api/v2/notification-actions/render")
        .send({ automationId: 1, subject: "Frost" })
        .expect(400);
      validateMiddlewareValues(invalid);
      assert.lengthOf(invalid.body.error.details, 1);

      const missing = await request(server)
        .post("/api/v2/notification-actions/render")
        .send({ automationId: 2000000, subject: "Frost", content: "Frost" })
        .expect(404);
      assert.deepEqual(missing.body.error.details, ["Automation not found."]);
    });

    it("rejects a preview for an action that is missing or belongs to another automation", async () => {
      const automationResponse = await request(server)
        .post("/api/v2/automations")
        .send({ name: "Preview owner", operator: "or" })
        .expect(201);
      const automationId = automationResponse.body.content.data.id as number;
      const actionResponse = await request(server)
        .post("/api/v2/notification-actions")
        .send({ automationId, subject: "Frost", content: "Frost" })
        .expect(201);
      const actionId = actionResponse.body.content.data.id as number;

      try {
        await request(server)
          .post("/api/v2/notification-actions/render")
          .send({
            automationId,
            subject: "Frost",
            content: "Frost",
            notificationActionId: actionId,
          })
          .expect(200);

        const other = await request(server)
          .post("/api/v2/notification-actions/render")
          .send({
            automationId: 1,
            subject: "Frost",
            content: "Frost",
            notificationActionId: actionId,
          })
          .expect(400);
        validateMiddlewareValues(other);
        assert.deepEqual(other.body.error.details, [
          `Notification action ${actionId} belongs to a different automation.`,
        ]);

        const missing = await request(server)
          .post("/api/v2/notification-actions/render")
          .send({ automationId, subject: "Frost", content: "Frost", notificationActionId: 2000000 })
          .expect(404);
        assert.deepEqual(missing.body.error.details, ["Notification action not found."]);
      } finally {
        await request(server).delete(`/api/v2/automations/${automationId}`).expect(200);
      }
    });
  });

  describe("Requests that Express and the spec could read differently", () => {
    it("has no route for an encoded condition type, which would not be validated", async () => {
      await request(server)
        .post("/api/v2/automations/1/conditions/week%64ay")
        .send({ groupType: "allOf", weekdays: 999 })
        .expect(404);
    });

    it("reads an id the way it was validated", async () => {
      const response = await request(server).delete("/api/v2/automations/1e9").expect(404);
      assert.deepEqual(response.body.error.details, ["Automation with Id 1e9 not found."]);
      await request(server).get("/api/v2/automations/1").expect(200);

      for (const path of ["output-actions", "notification-actions"]) {
        await request(server).get(`/api/v2/${path}/1`).expect(200);
        await request(server).delete(`/api/v2/${path}/1e9`).expect(404);
        await request(server).get(`/api/v2/${path}/1`).expect(200);
      }
    });
  });

  describe("Saved conditions and actions", async () => {
    const comparison = { groupType: "allOf", operator: "less", comparisonValue: 5 };
    for (const [type, body, changes] of [
      [
        "sensor",
        { ...comparison, sensorId: 1, readingType: "temperature" },
        { comparisonLookback: 3 },
      ],
      ["output", { ...comparison, outputId: 1 }, { comparisonValue: 7 }],
      ["time", { groupType: "anyOf", startTime: "08:00", endTime: "17:00" }, { endTime: "18:00" }],
      ["weekday", { groupType: "oneOf", weekdays: 3 }, { groupType: "allOf" }],
      ["month", { groupType: "allOf", months: 5 }, { months: 7 }],
      [
        "date-range",
        { groupType: "allOf", startMonth: 1, startDate: 2, endMonth: 3, endDate: 4 },
        { endDate: 5 },
      ],
    ] as const) {
      it(`returns the ${type} condition the same way when it is saved as when it is read`, async () => {
        const url = `/api/v2/automations/1/conditions/${type}`;
        const readAsync = async (id: number) =>
          (await request(server).get(`${url}/${id}`).expect(200)).body.content.data;

        const created = (await request(server).post(url).send(body).expect(201)).body.content.data;
        try {
          assert.deepEqual(created, await readAsync(created.id));

          const updated = await request(server)
            .patch(`${url}/${created.id}`)
            .send(changes)
            .expect(200);
          assert.notDeepEqual(updated.body.content.data, created);
          assert.deepEqual(updated.body.content.data, await readAsync(created.id));
        } finally {
          await request(server).delete(`${url}/${created.id}`).expect(200);
        }
      });
    }

    it("returns an output action the same way when it is saved as when it is read", async () => {
      const url = "/api/v2/output-actions";
      const created = (
        await request(server)
          .post(url)
          .send({ automationId: 1, outputId: 1, value: 50 })
          .expect(201)
      ).body.content.data;
      try {
        const read = await request(server).get(`${url}/${created.id}`).expect(200);
        assert.deepEqual(created, read.body.content.data);
      } finally {
        await request(server).delete(`${url}/${created.id}`).expect(200);
      }
    });
  });

  describe("Notification Episode Routes", async () => {
    it("rejects invalid filters", async () => {
      const response = await request(server)
        .get("/api/v2/notification-episodes?limit=0")
        .expect(400);
      validateMiddlewareValues(response);
      assert.deepEqual(response.body.error.details, ["limit must be at least 1"]);
    });

    it("returns an empty list for an action with no episodes", async () => {
      const response = await request(server)
        .get("/api/v2/notification-episodes?notificationActionId=2000000")
        .expect(200);
      assert.deepEqual(response.body.content.data, []);
    });
  });
});
