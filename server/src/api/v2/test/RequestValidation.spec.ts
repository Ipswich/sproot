import { readFileSync } from "node:fs";
import { assert } from "chai";
import express from "express";
import { load as loadYaml } from "js-yaml";
import * as sinon from "sinon";
import request from "supertest";
import { DI_KEYS } from "../../../utils/DependencyInjectionConstants";
import { VALID_DURATION_UNITS } from "../../../utils/DurationValidation";
import ApiRootV2 from "../ApiRootV2";
import { CONDITION_TYPES } from "../automations/handlers/ConditionHandlers";
import { formatErrorDetails, validateRequest } from "../RequestValidation";

const API_SPEC = "../api_spec/dist/openapi_v2.yaml";
const METHODS = ["get", "post", "put", "patch", "delete"] as const;
type Method = (typeof METHODS)[number];

type Schema = {
  $ref?: string;
  type?: string;
  nullable?: boolean;
  enum?: unknown[];
  pattern?: string;
  properties?: Record<string, Schema>;
  items?: Schema;
  allOf?: Schema[];
  oneOf?: Schema[];
  anyOf?: Schema[];
};
type Parameter = { name: string; in: string; allowReserved?: boolean; schema: Schema };
type Operation = {
  parameters?: Parameter[];
  requestBody?: unknown;
  responses: Record<string, unknown>;
};

const spec = loadYaml(readFileSync(API_SPEC, "utf8")) as {
  paths: Record<string, Partial<Record<Method, Operation>>>;
};

function resolve<T extends object>(value: T): T {
  const { $ref: ref } = value as { $ref?: string };
  if (ref === undefined) {
    return value;
  }
  const target = ref
    .slice(2)
    .split("/")
    .reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], spec);
  return resolve(target as T);
}

function jsonSchemaOf(bodyOrResponse: unknown): Schema {
  const { content } = resolve(bodyOrResponse as { content: Record<string, { schema: Schema }> });
  return content["application/json"]!.schema;
}

function propertiesOf(schema: Schema): Record<string, Schema> {
  const { properties, allOf = [] } = resolve(schema);
  return Object.assign({}, properties, ...allOf.map(propertiesOf));
}

function isNullable(schema: Schema | undefined): boolean {
  if (schema === undefined) {
    return false;
  }
  const { nullable, enum: values, oneOf = [], anyOf = [] } = resolve(schema);
  return (
    nullable === true || values?.includes(null) === true || [...oneOf, ...anyOf].some(isNullable)
  );
}

/** The properties of the first object inside the schema that has at least two of the fields, or the only one. */
function findObjectLike(
  schema: Schema,
  fields: string[],
  visited = new Set<Schema>(),
): Record<string, Schema> | undefined {
  const resolved = resolve(schema);
  if (visited.has(resolved)) {
    return undefined;
  }
  visited.add(resolved);
  const properties = propertiesOf(resolved);
  if (fields.filter((field) => field in properties).length >= Math.min(2, fields.length)) {
    return properties;
  }
  const { items, oneOf = [], anyOf = [] } = resolved;
  for (const child of [
    ...Object.values(properties),
    ...(items ? [items] : []),
    ...oneOf,
    ...anyOf,
  ]) {
    const found = findObjectLike(child, fields, visited);
    if (found) {
      return found;
    }
  }
  return undefined;
}

/** Answers 200 with the validated body, or with the details that the API would send. */
function createValidatedApp() {
  const app = express();
  app.use(express.json());
  app.use(validateRequest);
  app.use((req: express.Request, res: express.Response) => {
    res.status(200).json(req.body ?? null);
  });
  app.use(
    (
      err: { status?: number; errors?: unknown[] },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      res.status(err.status ?? 500).json(formatErrorDetails(err.errors));
    },
  );
  return app;
}

describe("RequestValidation", () => {
  const app = createValidatedApp();

  async function assertRejected(method: Method, path: string, body: object, details: string[]) {
    const response = await request(app)[method](`/api/v2${path}`).send(body);
    assert.equal(response.status, 400);
    assert.deepEqual(response.body, details);
  }

  it("builds a validator for every operation in the spec", async () => {
    const failures: string[] = [];
    for (const [path, operations] of Object.entries(spec.paths)) {
      const url = path.replace(/\{[^}]+\}/g, "1");
      for (const method of METHODS.filter((name) => operations[name] !== undefined)) {
        const response = await request(app)[method](url);
        if (response.status >= 500) {
          failures.push(`${method.toUpperCase()} ${path}: ${response.status}`);
        }
      }
    }
    assert.isNotEmpty(Object.keys(spec.paths));
    assert.deepEqual(failures, []);
  }).timeout(10_000);

  it("has every route of the API in the spec, since other routes answer 404", () => {
    const api = express();
    api.set(DI_KEYS.Logger, { error: sinon.stub() });
    const documented = Object.entries(spec.paths).flatMap(([path, operations]) =>
      METHODS.filter((method) => operations[method] !== undefined).map((method) => ({
        method,
        pattern: new RegExp(`^${path.replace(/\{[^}]+\}/g, "[^/]+")}/?$`),
      })),
    );

    const routes = routesOf(api);

    assert.isAbove(routes.length, 50);
    assert.deepEqual(
      routes.filter(
        ({ method, path }) =>
          !documented.some((route) => route.method === method && route.pattern.test(path)),
      ),
      [],
    );
  });

  it("accepts null in an update for every field that is returned as null", () => {
    const refused = Object.entries(spec.paths).flatMap(([path, { patch }]) => {
      if (!patch) {
        return [];
      }
      const sent = propertiesOf(jsonSchemaOf(patch.requestBody));
      const returned = findObjectLike(jsonSchemaOf(patch.responses["200"]), Object.keys(sent));
      assert.isDefined(returned, `${path} returns no object like the one it updates`);
      return Object.keys(sent)
        .filter((field) => isNullable(returned?.[field]) && !isNullable(sent[field]))
        .map((field) => `${path} ${field}`);
    });

    assert.deepEqual(refused, []);
  });

  it("answers 404 to routes and methods that are not in the spec", async () => {
    await request(app).get("/api/v2/not-a-route").expect(404, []);
    await request(app).put("/api/v2/device-zones").send({ name: "Shelf" }).expect(404, []);
  });

  it("keeps a path with extra slashes from reaching a handler unvalidated", async () => {
    const api = express();
    const updateAsync = sinon.stub().resolves();
    const getAllAsync = sinon.stub().resolves({});
    api.use(express.json());
    api.set(DI_KEYS.Logger, { error: sinon.stub() });
    api.set(DI_KEYS.AuthenticationService, { enabled: false });
    api.set(DI_KEYS.SettingsService, { updateAsync, getAllAsync });
    ApiRootV2(api);

    for (const path of ["/api/v2/settings//", "/api/v2/settings//?x=1"]) {
      const response = await request(api).patch(path).send({ "system.log_debug": "yes" });
      assert.equal(response.status, 404);
      assert.equal(response.body.error.name, "Not Found");
    }
    await request(api).patch("/api/v2/settings").send({ "system.log_debug": true }).expect(200);

    assert.isTrue(updateAsync.calledOnceWithExactly({ "system.log_debug": true }));
  });

  it("lets through query parameters and body fields that are not in the spec", async () => {
    await request(app).get("/api/v2/device-zones?extra=1").expect(200);
    await request(app)
      .post("/api/v2/device-zones")
      .send({ name: "Shelf", extra: 1 })
      .expect(200, { name: "Shelf", extra: 1 });
  });

  it("validates a HEAD request as the GET that answers it", async () => {
    const api = express();
    api.use(validateRequest);
    api.get("/api/v2/notification-deliveries", (req: express.Request, res: express.Response) => {
      res.setHeader("X-Limit", String(req.query["limit"])).json({});
    });
    const path = "/api/v2/notification-deliveries";

    const response = await request(api).head(path).expect(200);

    assert.equal(response.headers["x-limit"], "100");
    await request(app).head(`${path}?limit=abc`).expect(400);
    await request(app).head("/api/v2/not-a-route").expect(404);
    await request(app).head("/api/v2/authenticate/login").expect(404);
  });

  it("fills in the defaults of a body", async () => {
    const response = await request(app)
      .post("/api/v2/output-actions")
      .send({ automationId: 1, outputId: 1, value: 50 })
      .expect(200);
    assert.equal(response.body.precedence, "Normal");
  });

  it("reports everything that is wrong at once", () =>
    assertRejected("post", "/users", { username: "", password: "short", role: "owner" }, [
      "username must not be empty",
      "password must be at least 8 characters",
      "role must be one of viewer, operator, admin",
    ]));

  it("reports missing fields, wrong types and numbers out of range", async () => {
    await assertRejected("post", "/device-zones", {}, ["Missing required field: name"]);
    await assertRejected("put", "/outputs/1/manual-state", { value: 101 }, [
      "value must be at most 100",
    ]);
    await assertRejected("patch", "/outputs/1", { isPwm: "yes", failsafeValue: 1.5 }, [
      "isPwm must be true or false",
      "failsafeValue must be a whole number",
    ]);
  });

  it("reports ids that are not positive whole numbers", async () => {
    await assertRejected("delete", "/sensors/1abc", {}, ["sensorId must be a whole number"]);
    await assertRejected("delete", "/sensors/0", {}, ["sensorId must be at least 1"]);
    await assertRejected("delete", "/sensors/2147483648", {}, [
      "sensorId must be at most 2147483647",
    ]);
  });

  it("reports the invalid fields of a new and an updated sensor", async () => {
    const fields = {
      model: "THERMOCOUPLE",
      address: "",
      subcontrollerId: 0,
      pin: 1,
      deviceZoneId: "zone",
    };
    const details = [
      "model must be one of BME280, CAPACITIVE_MOISTURE_SENSOR, DS18B20, ADS1115, ESP32_BME280, ESP32_CAPACITIVE_MOISTURE_SENSOR, ESP32_DS18B20, ESP32_ADS1115",
      "subcontrollerId must be at least 1",
      "address must not be empty",
      "pin must be text",
      "deviceZoneId must be a whole number",
      "deviceZoneId is not in the expected format",
    ];
    await assertRejected("post", "/sensors", fields, [
      "Missing required field: name",
      "Missing required field: color",
      ...details,
    ]);
    await assertRejected("patch", "/sensors/1", fields, details);
    await assertRejected("patch", "/sensors/1", { lowCalibrationPoint: "low" }, [
      "lowCalibrationPoint must be a number",
    ]);
  });

  it("reports an empty, missing or too long name of a sensor and an output", async () => {
    for (const path of ["/sensors/1", "/outputs/1"]) {
      await assertRejected("patch", path, { name: "" }, ["name must not be empty"]);
      await assertRejected("patch", path, { name: null }, ["name must be text"]);
      await assertRejected("patch", path, { name: "a".repeat(65) }, [
        "name must be at most 64 characters",
      ]);
    }
  });

  it("reports the missing and invalid fields of an output", async () => {
    await assertRejected("post", "/outputs", {}, [
      "Missing required field: name",
      "Missing required field: model",
      "Missing required field: address",
      "Missing required field: pin",
      "Missing required field: isPwm",
      "Missing required field: isInvertedPwm",
      "Missing required field: color",
      "Missing required field: automationTimeout",
    ]);
    await assertRejected(
      "patch",
      "/outputs/1",
      { model: "TRIAC", pin: null, automationTimeout: 2147483648, failsafeValue: -1 },
      [
        "model must be one of PCA9685, TPLINK_SMART_PLUG, ESP32_PCA9685, OUTPUT_GROUP",
        "pin must be text",
        "automationTimeout must be at most 2147483647",
        "failsafeValue must be at least 0",
      ],
    );
    await assertRejected("put", "/outputs/1/control-mode", { controlMode: "off" }, [
      "controlMode must be one of manual, automatic",
    ]);
    for (const value of ["50", 50.5]) {
      await assertRejected("put", "/outputs/1/manual-state", { value }, [
        "value must be a whole number",
      ]);
    }
  });

  it("reports a negative automation timeout of a new and an updated output", async () => {
    const output = {
      name: "Light",
      model: "PCA9685",
      address: "0x40",
      pin: "0",
      isPwm: true,
      isInvertedPwm: false,
      color: "#ffffff",
    };
    for (const [method, path] of [
      ["post", "/outputs"],
      ["patch", "/outputs/1"],
    ] as const) {
      await assertRejected(method, path, { ...output, automationTimeout: -1 }, [
        "automationTimeout must be at least 0",
      ]);
      const agent = request(app);
      await agent[method](`/api/v2${path}`)
        .send({ ...output, automationTimeout: 0 })
        .expect(200);
    }
  });

  it("reports a fraction in the value of a new and an updated output action", async () => {
    const action = { automationId: 1, outputId: 1 };
    for (const [method, path] of [
      ["post", "/output-actions"],
      ["patch", "/output-actions/1"],
    ] as const) {
      await assertRejected(method, path, { ...action, value: 30.9 }, [
        "value must be a whole number",
      ]);
      for (const value of [0, 30, null]) {
        const agent = request(app);
        await agent[method](`/api/v2${path}`)
          .send({ ...action, value })
          .expect(200);
      }
    }
  });

  it("accepts a device zone as a number, as text or as none, and refuses other ids", async () => {
    for (const path of ["sensors", "outputs"]) {
      for (const deviceZoneId of [2, "2", "007", null, ""]) {
        await request(app).patch(`/api/v2/${path}/1`).send({ deviceZoneId }).expect(200);
      }
      for (const deviceZoneId of [0, "0", -1, 1.5, 2147483648, "zone"]) {
        await request(app).patch(`/api/v2/${path}/1`).send({ deviceZoneId }).expect(400);
      }
    }
  });

  it("limits a device zone to the largest id the database can store, as a number and as text", async () => {
    for (const path of ["sensors", "outputs"]) {
      for (const id of [
        1, 999999999, 1000000000, 1999999999, 2000000000, 2099999999, 2139999999, 2146999999,
        2147399999, 2147479999, 2147482999, 2147483599, 2147483639, 2147483640, 2147483647,
      ]) {
        for (const deviceZoneId of [id, `${id}`, `000${id}`]) {
          await request(app).patch(`/api/v2/${path}/1`).send({ deviceZoneId }).expect(200);
        }
      }
      for (const id of [
        2147483648, 2147483650, 2147483700, 2147484000, 2147490000, 2147500000, 2148000000,
        2150000000, 2200000000, 3000000000, 9999999999, 10000000000, 99999999999,
      ]) {
        for (const deviceZoneId of [id, `${id}`, `000${id}`]) {
          await request(app).patch(`/api/v2/${path}/1`).send({ deviceZoneId }).expect(400);
        }
      }
      await assertRejected("patch", `/${path}/1`, { deviceZoneId: "2147483648" }, [
        "deviceZoneId must be a whole number",
        "deviceZoneId is not in the expected format",
      ]);
    }
  });

  it("reports the missing and invalid fields of a new and a renamed device zone", async () => {
    for (const [method, path] of [
      ["post", "/device-zones"],
      ["patch", "/device-zones/1"],
    ] as const) {
      await assertRejected(method, path, {}, ["Missing required field: name"]);
      await assertRejected(method, path, { name: "" }, ["name must not be empty"]);
      await assertRejected(method, path, { name: null }, ["name must be text"]);
      await assertRejected(method, path, { name: "a".repeat(256) }, [
        "name must be at most 255 characters",
      ]);
    }
    await assertRejected("patch", "/device-zones/1.5", { name: "Shelf" }, [
      "deviceZoneId must be a whole number",
    ]);
    await assertRejected("delete", "/device-zones/1.5", {}, [
      "deviceZoneId must be a whole number",
    ]);
  });

  it("reports a model without available devices", async () => {
    await assertRejected("get", "/outputs/available-devices/TRIAC", {}, [
      "model must be one of PCA9685, TPLINK_SMART_PLUG, ESP32_PCA9685, OUTPUT_GROUP",
    ]);
    await assertRejected("get", "/sensors/available-devices/BME280?filterUsed=no", {}, [
      "filterUsed must be true or false",
    ]);
  });

  describe("data queries", () => {
    const timeRange = "timeRange.start=2024-01-01&timeRange.end=2024-01-02";

    for (const path of ["/sensors", "/outputs"]) {
      it(`reports missing and invalid options for ${path}`, async () => {
        await assertRejected("get", `${path}/1/data`, {}, [
          "Missing required field: timeRange.start",
          "Missing required field: timeRange.end",
        ]);
        await assertRejected(
          "get",
          `${path}/2147483648/data?${timeRange}&limit=10001&aggregates=avg&aggregates=mode&percentile=1.5`,
          {},
          [
            "limit must be at most 10000",
            "aggregates.1 must be one of min, max, avg, count, sum, stddev, percentile, first, last",
            "percentile must be at most 1",
            "id must be at most 2147483647",
          ],
        );
      });

      it(`refuses empty options and options that ${path} does not have`, async () => {
        await assertRejected("get", `${path}/1/data?${timeRange}&cursor=`, {}, [
          "Empty value found for query parameter 'cursor'",
        ]);
        const option = path === "/sensors" ? "metric=watts" : "readingTypes=temperature";
        await assertRejected("get", `${path}/1/data?${timeRange}&${option}`, {}, [
          `Unknown query parameter '${option.split("=")[0]}'`,
        ]);
      });
    }

    it("reports an unknown metric and reading type", async () => {
      await assertRejected("get", `/outputs/1/data?${timeRange}&metric=power`, {}, [
        "metric must be one of value, watts, volts, amps, energy",
      ]);
      await assertRejected("get", `/sensors/1/data?${timeRange}&readingTypes=light`, {}, [
        "readingTypes.0 must be one of temperature, humidity, pressure, moisture, voltage",
      ]);
    });
  });

  it("reports the missing and invalid settings of a new and an updated camera", async () => {
    await assertRejected("post", "/camera", {}, [
      "Missing required field: enabled",
      "Missing required field: name",
      "Missing required field: latestImageRefreshIntervalSeconds",
      "Missing required field: timelapseEnabled",
      "Missing required field: imageRetentionDays",
      "Missing required field: imageRetentionSize",
    ]);
    await request(app).patch("/api/v2/camera/1/settings").send({ name: "Bench" }).expect(200);
    for (const [method, path] of [
      ["post", "/camera"],
      ["patch", "/camera/1/settings"],
    ] as const) {
      await assertRejected(
        method,
        path,
        {
          enabled: "yes",
          name: "",
          captureUrl: null,
          latestImageRefreshIntervalSeconds: 61,
          timelapseEnabled: true,
          imageRetentionDays: -1,
          imageRetentionSize: 2147483648,
          timelapseInterval: 1441,
          timelapseStartOffsetSeconds: 1.5,
        },
        [
          "enabled must be true or false",
          "name must not be empty",
          "captureUrl must be text",
          "latestImageRefreshIntervalSeconds must be at most 60",
          "imageRetentionDays must be at least 0",
          "imageRetentionSize must be at most 2147483647",
          "timelapseInterval must be at most 1440",
          "timelapseStartOffsetSeconds must be a whole number",
        ],
      );
    }
  });

  it("accepts a clock time, an event or none for a timelapse, and refuses other times", async () => {
    const settings = {
      enabled: true,
      name: "Camera",
      latestImageRefreshIntervalSeconds: 60,
      timelapseEnabled: false,
      imageRetentionDays: 1,
      imageRetentionSize: 1,
    };
    for (const [time, status] of [
      ["08:00", 200],
      ["sunrise", 200],
      [null, 200],
      ["", 400],
      ["8:00", 400],
      ["25:00", 400],
      ["noon", 400],
    ] as const) {
      for (const field of ["timelapseStartTime", "timelapseEndTime"]) {
        await request(app)
          .patch("/api/v2/camera/1/settings")
          .send({ ...settings, [field]: time })
          .expect(status);
      }
    }
  });

  it("reports an invalid camera, date or test URL", async () => {
    for (const range of ["archive", "video"]) {
      await assertRejected("get", `/camera/zero/timelapse/${range}?from=yesterday&to=`, {}, [
        "from is not in the expected format",
        "to is not in the expected format",
        "cameraId must be a whole number",
      ]);
    }
    for (const day of ["today", "..%2F..%2Flatest", "2026-03-01%0A"]) {
      await assertRejected("get", `/camera/1/timelapse/days/${day}/video`, {}, [
        "day is not in the expected format",
      ]);
    }
    await assertRejected("get", "/camera/1/latest-image?captureNew=now", {}, [
      "captureNew must be true or false",
    ]);
    await assertRejected("get", "/camera/test/health", {}, ["Missing required field: healthUrl"]);
    await assertRejected("get", "/camera/test/health?healthUrl=camera", {}, [
      "healthUrl is not in the expected format",
    ]);
  });

  it("reports the missing and invalid fields of a new and an updated journal", async () => {
    const fields = {
      title: "a".repeat(65),
      description: 4,
      icon: "a".repeat(65),
      color: "a".repeat(33),
    };
    const details = [
      "title must be at most 64 characters",
      "description must be text",
      "icon must be at most 64 characters",
      "color must be at most 32 characters",
    ];
    await assertRejected("post", "/journals", fields, details);
    await assertRejected("patch", "/journals/1", fields, details);
    await assertRejected("post", "/journals", {}, ["Missing required field: title"]);
    await assertRejected("post", "/journals", { title: "Fern", archived: "true" }, [
      "archived must be true or false",
    ]);
    await assertRejected("patch", "/journals/1", { title: null, archived: "true" }, [
      "title must be text",
      "archived must be true or false",
    ]);
  });

  it("reports the missing and invalid fields of a new and an updated journal entry", async () => {
    const fields = { title: "a".repeat(65), content: null };
    const details = ["title must be at most 64 characters", "content must be text"];
    await assertRejected("post", "/journals/1/entries", fields, details);
    await assertRejected("patch", "/entries/1", fields, details);
    await assertRejected("post", "/journals/1/entries", {}, ["Missing required field: content"]);
    for (const [method, path] of [
      ["post", "/journals/1/entries"],
      ["patch", "/entries/1"],
    ] as const) {
      await assertRejected(method, path, { content: "" }, ["content must not be empty"]);
    }
  });

  for (const kind of ["journals", "entries"]) {
    it(`reports the missing and invalid fields of tags of ${kind}`, async () => {
      const fields = { name: "", color: "a".repeat(33) };
      const details = ["name must not be empty", "color must be at most 32 characters"];
      await assertRejected("post", `/tags/${kind}`, fields, details);
      await assertRejected("patch", `/tags/${kind}/1`, fields, details);
      await assertRejected("post", `/tags/${kind}`, {}, ["Missing required field: name"]);
      await assertRejected("patch", `/tags/${kind}/1`, { name: "a".repeat(33) }, [
        "name must be at most 32 characters",
      ]);
      for (const method of ["patch", "delete"] as const) {
        await assertRejected(method, `/tags/${kind}/0`, {}, ["tagId must be at least 1"]);
      }
    });

    it(`reports an invalid id or tag of ${kind}`, async () => {
      const idName = kind === "journals" ? "journalId" : "entryId";
      for (const method of ["get", "patch", "delete"] as const) {
        await assertRejected(method, `/${kind}/abc`, {}, [`${idName} must be a whole number`]);
      }
      await assertRejected("put", `/${kind}/abc/tags`, {}, [
        `${idName} must be a whole number`,
        "Missing required field: tagId",
      ]);
      await assertRejected("put", `/${kind}/1/tags`, { tagId: "1" }, [
        "tagId must be a whole number",
      ]);
      await assertRejected("delete", `/${kind}/0/tags/x`, {}, [
        `${idName} must be at least 1`,
        "tagId must be a whole number",
      ]);
    });
  }

  it("reports the missing and invalid fields of a new and a renamed subcontroller", async () => {
    await assertRejected("post", "/subcontrollers", {}, [
      "Missing required field: name",
      "Missing required field: hostName",
    ]);
    await assertRejected("post", "/subcontrollers", { name: "", hostName: 5 }, [
      "name must not be empty",
      "hostName must be text",
    ]);
    await assertRejected("patch", "/subcontrollers/1", { name: "" }, ["name must not be empty"]);
    await assertRejected("patch", "/subcontrollers/1", { name: "a".repeat(256) }, [
      "name must be at most 255 characters",
    ]);
  });

  it("reports the missing and invalid fields of an ESP32 to adopt", async () => {
    await assertRejected("post", "/subcontrollers/esp32/adopt", {}, [
      "Missing required field: hostName",
      "Missing required field: version",
      "Missing required field: protocol",
    ]);
    await assertRejected(
      "post",
      "/subcontrollers/esp32/adopt",
      { hostName: "a".repeat(64), version: "1".repeat(33), protocol: 1.5, name: "" },
      [
        "hostName must be at most 63 characters",
        "version must be at most 32 characters",
        "protocol must be a whole number",
        "name must not be empty",
      ],
    );
    await assertRejected(
      "post",
      "/subcontrollers/esp32/adopt",
      { hostName: "", version: "", protocol: "1" },
      [
        "hostName must not be empty",
        "version must not be empty",
        "protocol must be a whole number",
      ],
    );
  });

  it("reports a missing or invalid hotspot password", async () => {
    const path = "/subcontrollers/1/esp32/provisioned";
    await assertRejected("post", path, {}, ["Missing required field: apPassword"]);
    await assertRejected("post", path, { apPassword: "" }, ["apPassword must not be empty"]);
    await assertRejected("post", path, { apPassword: 5 }, ["apPassword must be text"]);
  });

  it("reports an invalid subcontroller id", async () => {
    for (const [method, path, body] of [
      ["patch", "/subcontrollers/1.5", {}],
      ["delete", "/subcontrollers/1.5", {}],
      ["get", "/subcontrollers/1.5/connection-status", {}],
      ["get", "/subcontrollers/1.5/hotspot-password", {}],
      ["post", "/subcontrollers/1.5/esp32/provisioned", { apPassword: "password" }],
      ["get", "/subcontrollers/firmware/esp32/ota-update/1.5", {}],
      ["post", "/subcontrollers/firmware/esp32/ota-update/1.5", {}],
    ] as const) {
      await assertRejected(method, path, body, ["deviceId must be a whole number"]);
    }
  });

  it("reports a withContent that is not true or false", async () => {
    for (const path of ["/journals/1/entries", "/entries/1"]) {
      await assertRejected("get", `${path}?withContent=maybe`, {}, [
        "withContent must be true or false",
      ]);
    }
  });

  it("reports values too long for their column", () =>
    assertRejected("post", "/automations", { name: "a".repeat(33), operator: "and" }, [
      "name must be at most 32 characters",
    ]));

  it("reports unknown settings", () =>
    assertRejected("patch", "/settings", { "unknown.key": "value" }, [
      "Unknown field: unknown.key",
    ]));

  it("accepts a positive amount of any known unit as a duration, and refuses other text", async () => {
    for (const setting of [
      "sensors.data_retention",
      "outputs.data_retention",
      "system.backup_retention",
      "notifications.stale_after",
      "notifications.episode_retention",
      "notifications.max_delivery_age",
    ]) {
      for (const unit of VALID_DURATION_UNITS) {
        await request(app)
          .patch("/api/v2/settings")
          .send({ [setting]: `10 ${unit}` })
          .expect(200);
      }
      await request(app)
        .patch("/api/v2/settings")
        .send({ [setting]: null })
        .expect(200);
      for (const duration of ["", "soon", "0 days", "-1 days", "1.5 days", "5 bananas", "5days"]) {
        await assertRejected("patch", "/settings", { [setting]: duration }, [
          `${setting} is not in the expected format`,
        ]);
      }
      await assertRejected("patch", "/settings", { [setting]: 30 }, [`${setting} must be text`]);
    }
  });

  it("reports settings of the wrong type and other temperature units", async () => {
    await assertRejected(
      "patch",
      "/settings",
      {
        "system.log_debug": "yes",
        "system.latitude": 91,
        "notifications.temperature_unit": "kelvin",
        "notifications.heartbeat_url": `https://x/${"a".repeat(2048)}`,
      },
      [
        "system.log_debug must be true or false",
        "system.latitude must be text",
        "notifications.temperature_unit must be one of celsius, fahrenheit",
        "notifications.heartbeat_url must be at most 2048 characters",
      ],
    );
    await request(app)
      .patch("/api/v2/settings")
      .send({ "notifications.temperature_unit": null })
      .expect(400);
  });

  it("reports missing and invalid credentials", async () => {
    for (const path of ["/authenticate/login", "/authenticate/token"]) {
      await assertRejected("post", path, {}, ["Missing required field: password"]);
      await assertRejected("post", path, { username: {}, password: 5 }, [
        "username must be text",
        "password must be text",
      ]);
      await assertRejected("post", path, { username: null, password: null }, [
        "username must be text",
        "password must be text",
      ]);
      await assertRejected("post", path, { username: "", password: "" }, [
        "username must not be empty",
        "password must not be empty",
      ]);
      await request(app).post(`/api/v2${path}`).expect(415);
      await request(app).post(`/api/v2${path}`).send({ password: "tomato" }).expect(200);
    }
  });

  it("validates every spelling of a path that reaches the route", async () => {
    for (const path of ["/authenticate/login/", "/Authenticate/LOGIN", "/authenticate/login?x=1"]) {
      await assertRejected("post", path, { password: 5 }, ["password must be text"]);
    }
  });

  it("reports missing and invalid fields of a user", async () => {
    await assertRejected("post", "/users", {}, [
      "Missing required field: username",
      "Missing required field: password",
      "Missing required field: role",
    ]);
    const invalid = { username: "a".repeat(33), password: 12345678, email: 5, role: "root" };
    const details = [
      "username must be at most 32 characters",
      "password must be text",
      "email must be text",
      "role must be one of viewer, operator, admin",
    ];
    await assertRejected("post", "/users", invalid, details);
    await assertRejected("patch", "/users/3", invalid, details);
    for (const id of ["x", "0", "1.5", "9999999999"]) {
      await request(app).get(`/api/v2/users/${id}`).expect(400);
      await request(app).patch(`/api/v2/users/${id}`).send({}).expect(400);
      await request(app).delete(`/api/v2/users/${id}`).expect(400);
    }
  });

  it("reports missing and weak passwords when users change their own", async () => {
    await assertRejected("put", "/users/me/password", {}, [
      "Missing required field: currentPassword",
      "Missing required field: newPassword",
    ]);
    await assertRejected(
      "put",
      "/users/me/password",
      { currentPassword: "", newPassword: "short" },
      ["currentPassword must not be empty", "newPassword must be at least 8 characters"],
    );
  });

  it("accepts times, URLs and addresses in the query that are not URL encoded", async () => {
    const timeRange =
      "timeRange.start=2026-12-29T23:00:00.000Z&timeRange.end=2026-12-30T23:00:00.000Z";
    for (const path of [
      `/sensors/1/data?${timeRange}&cursor=MjAyNi0xMi0zMA==`,
      `/outputs/1/data?${timeRange}&cursor=MjAyNi0xMi0zMA==`,
      "/sensors/available-devices/BME280?address=fe80::1",
      "/outputs/available-devices/TPLINK_SMART_PLUG?address=fe80::1",
      "/camera/test/latest-image?captureUrl=http://camera:3002/capture",
      "/camera/test/stream?streamUrl=http://camera:3002/stream.mjpg",
      "/camera/test/health?healthUrl=http://camera:3002/health",
    ]) {
      const response = await request(app).get(`/api/v2${path}`);
      assert.equal(response.status, 200, `${path}: ${JSON.stringify(response.body)}`);
    }
  });

  it("accepts a space sent as a plus sign, as browsers encode it", async () => {
    const timeRange =
      "timeRange.start=2026-12-29T23%3A00%3A00.000Z&timeRange.end=2026-12-30T23%3A00%3A00.000Z";
    for (const path of ["/sensors/1/data", "/outputs/1/data"]) {
      await request(app).get(`/api/v2${path}?${timeRange}&downsample=30+minutes`).expect(200);
    }
  });

  it("lets every free text query parameter hold reserved characters", () => {
    const freeText = Object.entries(spec.paths).flatMap(([path, operations]) =>
      METHODS.flatMap((method) => operations[method]?.parameters ?? [])
        .map(resolve)
        .filter(({ in: location, schema }) => {
          const { type, enum: values, pattern } = resolve(schema);
          return location === "query" && type === "string" && !values && !pattern;
        })
        .map(({ name, allowReserved }) => ({ parameter: `${path} ${name}`, allowReserved })),
    );

    assert.isNotEmpty(freeText);
    assert.deepEqual(
      freeText.filter(({ allowReserved }) => !allowReserved),
      [],
    );
  });

  it("reports a body that is not an object", () =>
    assertRejected("post", "/device-zones", [1], ["Request body must be an object"]));

  it("reports only what is wrong inside a field that can be null", async () => {
    const action = { automationId: 1, outputId: 1, value: 50 };
    await assertRejected("post", "/output-actions", { ...action, range: { minimum: 200 } }, [
      "range.minimum must be at most 100",
    ]);
    await assertRejected("post", "/output-actions", { ...action, range: "all" }, [
      "range must be an object",
    ]);
  });

  it("accepts null for the curve, range and variation of an output action", async () => {
    const action = { value: 50, curve: null, range: null, variation: null };
    await request(app)
      .post("/api/v2/output-actions")
      .send({ automationId: 1, outputId: 1, ...action })
      .expect(200);
    await request(app).patch("/api/v2/output-actions/1").send(action).expect(200);
    await assertRejected("patch", "/output-actions/1", { curve: "daily" }, [
      "curve must be an object",
    ]);
  });

  it("reports only the errors of the kind of curve that was sent", () =>
    assertRejected(
      "post",
      "/output-actions",
      {
        automationId: 1,
        outputId: 1,
        curve: {
          input: "cycle",
          everySeconds: 5,
          points: [{ atSeconds: 0, level: 101, transition: "linear" }],
        },
      },
      [
        "curve.everySeconds must be at least 10",
        "curve.points must have at least 2 items",
        "curve.points.0.level must be at most 100",
      ],
    ));

  it("reports the invalid settings of a new and an updated notification action", async () => {
    const settings = {
      subject: "x".repeat(129),
      content: "",
      resolveContent: 4,
      severity: "critical",
      notifyOnResolve: "yes",
      triggerDelaySeconds: -1,
      resolveDelaySeconds: 1.5,
      cooldownSeconds: 86_401,
      renotifySeconds: 59,
      destinationIds: Array(51).fill(1),
    };
    const details = [
      "subject must be at most 128 characters",
      "content must not be empty",
      "resolveContent must be text",
      "severity must be one of info, success, warning, failure",
      "notifyOnResolve must be true or false",
      "triggerDelaySeconds must be at least 0",
      "resolveDelaySeconds must be a whole number",
      "cooldownSeconds must be at most 86400",
      "renotifySeconds must be at least 60",
      "destinationIds must have at most 50 items",
    ];
    await assertRejected(
      "post",
      "/notification-actions",
      { automationId: 1, ...settings },
      details,
    );
    await assertRejected("patch", "/notification-actions/1", settings, details);
  });

  it("fills in the defaults of a new notification destination, but not of an update", async () => {
    const body = { name: "Phone", appriseUrl: "pover://user@token" };
    await request(app)
      .post("/api/v2/notification-destinations")
      .send(body)
      .expect(200, {
        ...body,
        minSeverity: "info",
        maxPerHour: 20,
        maxBodyLength: null,
        enabled: true,
      });
    await request(app)
      .patch("/api/v2/notification-destinations/1")
      .send({ maxBodyLength: null })
      .expect(200, { maxBodyLength: null });
  });

  it("reports the missing and invalid fields of a new and an updated notification destination", async () => {
    const url = `pover://${"secret".repeat(400)}`;
    const fields = {
      name: "x".repeat(65),
      appriseUrl: url,
      minSeverity: "critical",
      maxPerHour: 0,
      maxBodyLength: 31,
      enabled: "yes",
    };
    const details = [
      "name must be at most 64 characters",
      "appriseUrl must be at most 2048 characters",
      "minSeverity must be one of info, success, warning, failure",
      "maxPerHour must be at least 1",
      "maxBodyLength must be at least 32",
      "enabled must be true or false",
    ];
    await assertRejected("post", "/notification-destinations", fields, details);
    await assertRejected("patch", "/notification-destinations/1", fields, details);
    await assertRejected("post", "/notification-destinations", {}, [
      "Missing required field: name",
      "Missing required field: appriseUrl",
    ]);
    await assertRejected(
      "patch",
      "/notification-destinations/1",
      { name: "", appriseUrl: 4, maxPerHour: 1001, maxBodyLength: 10_001 },
      [
        "name must not be empty",
        "appriseUrl must be text",
        "maxPerHour must be at most 1000",
        "maxBodyLength must be at most 10000",
      ],
    );
    await request(app).post("/api/v2/notification-destinations").expect(415);
  });

  it("reports an invalid notification destination id", async () => {
    for (const [method, path] of [
      ["get", ""],
      ["patch", ""],
      ["delete", ""],
      ["post", "/test"],
    ] as const) {
      await assertRejected(method, `/notification-destinations/1.5${path}`, {}, [
        "notificationDestinationId must be a whole number",
      ]);
    }
  });

  it("reports invalid filters of notification episodes and deliveries", async () => {
    await assertRejected(
      "get",
      "/notification-episodes?notificationActionId=two&open=yes&limit=501",
      {},
      [
        "notificationActionId must be a whole number",
        "open must be true or false",
        "limit must be at most 500",
      ],
    );
    await assertRejected(
      "get",
      "/notification-deliveries?notificationDestinationId=2147483648&status=queued&limit=0",
      {},
      [
        "notificationDestinationId must be at most 2147483647",
        "status must be one of pending, sending, sent, failed, expired, superseded, suppressed, cancelled",
        "limit must be at least 1",
      ],
    );
    await assertRejected("get", "/notification-episodes?limit=", {}, [
      "limit must be a whole number",
    ]);
  });

  it("reports a missing or invalid automation in the query", async () => {
    for (const path of ["placeholders", "missing-placeholders"]) {
      await assertRejected("get", `/notification-actions/${path}`, {}, [
        "Missing required field: automationId",
      ]);
      await assertRejected("get", `/notification-actions/${path}?automationId=0`, {}, [
        "automationId must be at least 1",
      ]);
    }
  });

  describe("conditions", () => {
    const COMPARISON = { groupType: "allOf", operator: "less", comparisonValue: 5 };
    const VALID: Record<string, object> = {
      sensor: { ...COMPARISON, sensorId: 1, readingType: "temperature", comparisonLookback: null },
      output: { ...COMPARISON, outputId: 1, metric: "watts", comparisonLookback: 5 },
      time: {
        groupType: "anyOf",
        startTime: "sunrise",
        startOffsetSeconds: -600,
        endTime: "18:00",
        endOffsetSeconds: null,
        repeatInterval: 30,
        repeatDuration: 10,
        phaseAnchorType: "fixed",
        phaseAnchorValue: "2026-01-01T00:00:00Z",
      },
      weekday: { groupType: "oneOf", weekdays: 127 },
      month: { groupType: "allOf", months: 4095 },
      "date-range": { groupType: "allOf", startMonth: 1, startDate: 1, endMonth: 12, endDate: 31 },
    };
    const INVALID: [type: string, fields: object, details: string[]][] = [
      [
        "sensor",
        {
          groupType: "all",
          sensorId: "1",
          readingType: "mood",
          operator: "<",
          comparisonValue: 100000,
          comparisonLookback: 1.5,
        },
        [
          "groupType must be one of allOf, anyOf, oneOf",
          "sensorId must be a whole number",
          "operator must be one of equal, notEqual, greater, less, greaterOrEqual, lessOrEqual",
          "comparisonValue must be at most 99999.9999999",
          "comparisonLookback must be a whole number",
        ],
      ],
      [
        "output",
        { outputId: 0, metric: "amps", comparisonValue: null, comparisonLookback: -1 },
        [
          "outputId must be at least 1",
          "metric must be one of value, watts",
          "comparisonValue must be a number",
          "comparisonLookback must be at least 0",
        ],
      ],
      [
        "time",
        {
          startTime: "25:00",
          startOffsetSeconds: 0.5,
          repeatInterval: 0,
          repeatDuration: -1,
          phaseAnchorType: "noon",
          phaseAnchorValue: "a".repeat(65),
        },
        [
          "startTime is not in the expected format",
          "startOffsetSeconds must be a whole number",
          "repeatInterval must be at least 1",
          "repeatDuration must be at least 1",
          "phaseAnchorType must be one of default, epoch, window, clock, fixed",
          "phaseAnchorValue must be at most 64 characters",
        ],
      ],
      ["weekday", { weekdays: 128 }, ["weekdays must be at most 127"]],
      ["month", { months: -1 }, ["months must be at least 0"]],
      [
        "date-range",
        { startMonth: 0, startDate: 32, endMonth: 13, endDate: 0 },
        [
          "startMonth must be at least 1",
          "startDate must be at most 31",
          "endMonth must be at most 12",
          "endDate must be at least 1",
        ],
      ],
    ];

    for (const type of CONDITION_TYPES) {
      it(`accepts a valid ${type} condition, and an update without fields`, async () => {
        const path = `/api/v2/automations/1/conditions/${type}`;
        await request(app).post(path).send(VALID[type]!).expect(200);
        await request(app).patch(`${path}/1`).send({}).expect(200);
      });
    }

    for (const [type, fields, details] of INVALID) {
      it(`reports invalid fields of a new and an updated ${type} condition`, async () => {
        const path = `/automations/1/conditions/${type}`;
        for (const [method, url, body] of [
          ["post", path, { ...VALID[type], ...fields }],
          ["patch", `${path}/1`, fields],
        ] as const) {
          const response = await request(app)[method](`/api/v2${url}`).send(body);
          assert.equal(response.status, 400);
          assert.includeMembers(response.body, details);
        }
      });
    }

    it("reports the fields that a type of condition needs", () =>
      assertRejected("post", "/automations/1/conditions/weekday", VALID["month"]!, [
        "Missing required field: weekdays",
      ]));

    it("accepts a time condition without times", async () => {
      await request(app)
        .post("/api/v2/automations/1/conditions/time")
        .send({ groupType: "allOf", startTime: null, endTime: null })
        .expect(200);
    });
  });

  describe("formatErrorDetails", () => {
    it("keeps strings, and the message of errors that are not about a field", () => {
      assert.deepEqual(
        formatErrorDetails(["Already a string", { path: "/", message: "unsupported media type" }]),
        ["Already a string", "unsupported media type"],
      );
    });

    it("returns an empty array when there are no details", () => {
      assert.deepEqual(formatErrorDetails(undefined), []);
    });
  });
});

type Layer = {
  route?: { path: string; stack: { method?: string }[] };
  handle: { stack?: Layer[] };
};

/** The API's routes, with a value in place of each parameter. */
function routesOf(app: express.Express): { method: string; path: string }[] {
  const uses = sinon.spy();
  const api = Object.assign(Object.create(app), {
    use: (...args: unknown[]) => {
      uses(...args);
      return app;
    },
  }) as express.Express;
  ApiRootV2(api);
  return uses.args.flatMap(([path, ...handlers]: unknown[]) =>
    (handlers.flat() as Layer["handle"][]).flatMap((handler) =>
      typeof path === "string" ? routesIn(handler, path) : [],
    ),
  );
}

function routesIn(router: Layer["handle"], prefix: string): { method: string; path: string }[] {
  return (router.stack ?? []).flatMap(({ route, handle }) => {
    if (!route) {
      return routesIn(handle, prefix);
    }
    const path = `${prefix}${route.path}`.replace(/:\w+/g, "1");
    return route.stack.flatMap(({ method }) => (method ? [{ method, path }] : []));
  });
}
