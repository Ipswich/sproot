import { readFileSync } from "node:fs";
import { assert } from "chai";
import express from "express";
import { load as loadYaml } from "js-yaml";
import * as sinon from "sinon";
import request from "supertest";
import { DI_KEYS } from "../../../utils/DependencyInjectionConstants";
import ApiRootV2 from "../ApiRootV2";
import { formatErrorDetails, validateRequest } from "../RequestValidation";

const API_SPEC = "../api_spec/dist/openapi_v2.yaml";
const METHODS = ["get", "post", "put", "patch", "delete"] as const;
type Method = (typeof METHODS)[number];

const spec = loadYaml(readFileSync(API_SPEC, "utf8")) as {
  paths: Record<string, Partial<Record<Method, { responses: Record<string, unknown> }>>>;
};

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

  it("has every route of the API in the spec, since other routes are not validated", () => {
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

  it("lets through routes, methods, query parameters and body fields that are not in the spec", async () => {
    await request(app).get("/api/v2/not-a-route").expect(200);
    await request(app).head("/api/v2/device-zones").expect(200);
    await request(app).get("/api/v2/device-zones?extra=1").expect(200);
    await request(app)
      .post("/api/v2/device-zones")
      .send({ name: "Shelf", extra: 1 })
      .expect(200, { name: "Shelf", extra: 1 });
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

  it("reports values too long for their column", () =>
    assertRejected("post", "/automations", { name: "a".repeat(33), operator: "and" }, [
      "name must be at most 32 characters",
    ]));

  it("reports unknown settings", () =>
    assertRejected("patch", "/settings", { "unknown.key": "value" }, [
      "Unknown field: unknown.key",
    ]));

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
