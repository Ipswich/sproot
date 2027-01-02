import { readdirSync, readFileSync } from "node:fs";
import { assert } from "chai";
import cookieParser from "cookie-parser";
import express from "express";
import { hasRole, isUserRole, USER_ROLES, UserRole } from "@sproot/common/authentication/UserRole";
import { load as loadYaml } from "js-yaml";
import * as sinon from "sinon";
import request from "supertest";
import { DI_KEYS } from "../../../utils/DependencyInjectionConstants";
import ApiRootV2 from "../ApiRootV2";
import { REDACTED } from "../../../utils/redactSensitiveFields";

const API_SPEC_FOLDER = "../api_spec";
const API_SPEC = `${API_SPEC_FOLDER}/dist/openapi_v2.yaml`;
const METHODS = ["get", "post", "put", "patch", "delete"] as const;

describe("ApiRootV2", () => {
  it("registers its middleware under names that tracing can show", () => {
    const app = express();
    app.set(DI_KEYS.Logger, { error: sinon.stub() });

    ApiRootV2(app);

    const layerNames = (app.router.stack as { name: string }[]).map((layer) => layer.name);
    assert.include(layerNames, "addDefaultProperties");
    assert.include(layerNames, "authenticateMiddleware");
    assert.equal(layerNames.at(-1), "apiErrorHandler");
  });

  it("has every path of the domain files in the bundled spec", () => {
    const readPaths = (file: string) =>
      Object.keys((loadYaml(readFileSync(file, "utf8")) as { paths?: object }).paths ?? {});
    const domainPaths = readdirSync(API_SPEC_FOLDER)
      .filter((name) => name.endsWith(".yaml") && name !== "openapi_v2.yaml")
      .flatMap((name) => readPaths(`${API_SPEC_FOLDER}/${name}`));

    assert.isNotEmpty(domainPaths);
    assert.sameMembers(readPaths(API_SPEC), domainPaths);
  });

  it("lists the ways to sign in on every operation that needs a role", () => {
    const spec = loadYaml(readFileSync(API_SPEC, "utf8")) as {
      paths: Record<
        string,
        Partial<
          Record<(typeof METHODS)[number], { "x-minimum-role"?: string; security?: object[] }>
        >
      >;
    };

    const differing = Object.entries(spec.paths).flatMap(([path, operations]) =>
      METHODS.filter((method) => {
        const operation = operations[method];
        const schemes = (operation?.security ?? []).flatMap((scheme) => Object.keys(scheme));
        return (
          operation?.["x-minimum-role"] !== undefined &&
          schemes.sort().join() !== "bearerAuth,cookieAuth"
        );
      }).map((method) => `${method.toUpperCase()} ${path}`),
    );

    assert.deepEqual(differing, []);
  });

  it("rejects every documented route without a session, except ping and authenticate", async () => {
    const app = express();
    app.set(DI_KEYS.Logger, { error: sinon.stub() });
    app.set(DI_KEYS.AuthenticationService, { enabled: true });
    ApiRootV2(app);
    const spec = loadYaml(readFileSync(API_SPEC, "utf8")) as {
      paths: Record<string, Partial<Record<(typeof METHODS)[number], unknown>>>;
    };
    const unprotected: string[] = [];

    for (const [path, operations] of Object.entries(spec.paths)) {
      if (/^\/api\/v2\/(ping|authenticate)(\/|$)/.test(path)) {
        continue;
      }
      const url = path.replace(/\{[^}]+\}/g, "1");
      for (const method of METHODS.filter((name) => operations[name] !== undefined)) {
        const response = await request(app)[method](url);
        if (response.status !== 401) {
          unprotected.push(`${method.toUpperCase()} ${path}: ${response.status}`);
        }
      }
    }

    assert.isAbove(Object.keys(spec.paths).length, 10);
    assert.deepEqual(unprotected, []);
  });

  describe("roles", () => {
    /** Admin operations that act on the host. No role is above admin, so there is nothing to compare. */
    const SKIPPED_FOR_ADMIN = /^\/api\/v2\/system\//;
    const CAMERA = {
      enabled: true,
      name: "Camera",
      latestImageRefreshIntervalSeconds: 60,
      timelapseEnabled: false,
      imageRetentionDays: 1,
      imageRetentionSize: 1,
    };
    /** Requests for operations whose own role check comes after request validation. */
    const VALID_REQUESTS: Record<string, { model?: string; query?: object; body?: object }> = {
      "POST /api/v2/outputs": {
        body: {
          name: "Output",
          model: "PCA9685",
          address: "0x40",
          pin: "0",
          isPwm: true,
          isInvertedPwm: false,
          color: "red",
          automationTimeout: 60,
        },
      },
      "PATCH /api/v2/outputs/{outputId}": { body: {} },
      "GET /api/v2/outputs/available-devices/{model}": { model: "PCA9685" },
      "GET /api/v2/sensors/available-devices/{model}": { model: "BME280" },
      "POST /api/v2/camera": { body: CAMERA },
      "PATCH /api/v2/camera/{cameraId}/settings": { body: CAMERA },
      "GET /api/v2/camera/test/latest-image": { query: { captureUrl: "http://camera/" } },
      "GET /api/v2/camera/test/stream": { query: { streamUrl: "http://camera/" } },
      "GET /api/v2/camera/test/health": { query: { healthUrl: "http://camera/" } },
    };

    it("enforces the minimum role the spec gives each operation, no more and no less", async () => {
      const app = express();
      let role: UserRole = "viewer";
      app.use(cookieParser());
      app.use(express.json());
      app.set(DI_KEYS.Logger, { error: sinon.stub(), warn: sinon.stub(), info: sinon.stub() });
      app.set(DI_KEYS.AuthenticationService, {
        enabled: true,
        getSessionAsync: async () => ({ user: { id: 1, role }, expiresAt: new Date() }),
      });
      ApiRootV2(app);
      const spec = loadYaml(readFileSync(API_SPEC, "utf8")) as {
        paths: Record<
          string,
          Partial<Record<(typeof METHODS)[number], { "x-minimum-role"?: UserRole }>>
        >;
      };
      const mismatches: string[] = [];

      for (const [path, operations] of Object.entries(spec.paths)) {
        if (/^\/api\/v2\/(ping|authenticate)(\/|$)/.test(path)) {
          continue;
        }
        for (const method of METHODS.filter((name) => operations[name] !== undefined)) {
          const minimum = operations[method]!["x-minimum-role"];
          if (!isUserRole(minimum)) {
            mismatches.push(`${method.toUpperCase()} ${path}: no x-minimum-role`);
            continue;
          }
          for (role of USER_ROLES) {
            if (role === "admin" && SKIPPED_FOR_ADMIN.test(path)) {
              continue;
            }
            const {
              model = "1",
              query = {},
              body,
            } = VALID_REQUESTS[`${method.toUpperCase()} ${path}`] ?? {};
            const url = path.replace(/\{[^}]+\}/g, model);
            const agent = request(app);
            const response = await agent[method](url)
              .set("Authorization", "Bearer token")
              .query(query)
              .send(body);
            const isAllowed = response.status !== 403;
            if (isAllowed !== hasRole(role, minimum)) {
              mismatches.push(`${method.toUpperCase()} ${path} as ${role}: ${response.status}`);
            }
          }
        }
      }

      assert.deepEqual(mismatches, []);
    }).timeout(20_000);
  });

  describe("error handler", () => {
    type ErrorHandler = (
      err: { status?: number; name?: string; errors?: unknown[] },
      req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => void;

    function setUp() {
      const app = express();
      const logger = { error: sinon.stub() };
      app.set(DI_KEYS.Logger, logger);
      ApiRootV2(app);
      const handler = (app.router.stack as unknown as { handle: ErrorHandler }[]).at(-1)!.handle;
      const res = {
        locals: { defaultProperties: { timestamp: "now", requestId: "abc123" } },
        setHeader: sinon.stub(),
        status: sinon.stub().returnsThis(),
        json: sinon.stub(),
      };
      const req = {
        method: "POST",
        originalUrl: "/api/v2/sensors?x=1",
        body: { name: "s", password: "hunter2" },
        query: { x: "1", token: "jwt" },
      };
      return { handler, logger, req, res };
    }

    it("logs a 500 with the request and error as fields", () => {
      const { handler, logger, req, res } = setUp();

      handler(
        { status: 500, name: "DatabaseError", errors: ["boom"] },
        req as unknown as express.Request,
        res as unknown as express.Response,
        sinon.stub() as unknown as express.NextFunction,
      );

      assert.isTrue(res.status.calledOnceWith(500));
      assert.deepEqual(logger.error.firstCall.args, [
        "Internal server error",
        {
          "sproot.http.request.method": "POST",
          "sproot.http.request.url": "/api/v2/sensors?x=1",
          "sproot.http.request.body": { name: "s", password: REDACTED },
          "sproot.http.request.query": { x: "1", token: REDACTED },
          "sproot.http.response.status_code": 500,
          "sproot.http.request.id": "abc123",
          "sproot.error.name": "DatabaseError",
          "sproot.error.details": ["boom"],
        },
      ]);
    });

    it("logs an error thrown without a status as a 500 with its exception", () => {
      const { handler, logger, req, res } = setUp();
      const error = new TypeError("undefined is not a function");

      handler(
        error,
        req as unknown as express.Request,
        res as unknown as express.Response,
        sinon.stub() as unknown as express.NextFunction,
      );

      assert.isTrue(res.status.calledOnceWith(500));
      assert.isTrue(logger.error.calledOnce);
      const [message, fields] = logger.error.firstCall.args;
      assert.equal(message, "Internal server error");
      assert.strictEqual(fields.err, error);
      assert.equal(fields["sproot.http.response.status_code"], 500);
      assert.equal(fields["sproot.error.name"], "TypeError");
    });

    it("echoes the request in a 500, redacted only in the log", () => {
      const { handler, req, res } = setUp();

      handler(
        { status: 500 },
        req as unknown as express.Request,
        res as unknown as express.Response,
        sinon.stub() as unknown as express.NextFunction,
      );

      assert.equal(res.json.firstCall.args[0].error.request.body.password, "hunter2");
    });

    it("neither logs nor echoes the request of other errors", () => {
      const { handler, logger, req, res } = setUp();

      handler(
        { status: 400, name: "Bad Request" },
        req as unknown as express.Request,
        res as unknown as express.Response,
        sinon.stub() as unknown as express.NextFunction,
      );

      assert.isTrue(res.status.calledOnceWith(400));
      assert.notProperty(res.json.firstCall.args[0].error, "request");
      assert.isTrue(logger.error.notCalled);
    });

    it("formats request validation errors as strings", () => {
      const { handler, res } = setUp();

      handler(
        {
          status: 400,
          name: "Bad Request",
          errors: [{ path: "/body/name", message: "must be string", errorCode: "type" }],
        },
        { method: "POST", originalUrl: "/api/v2/sensors" } as unknown as express.Request,
        res as unknown as express.Response,
        sinon.stub() as unknown as express.NextFunction,
      );

      assert.deepEqual(res.json.firstCall.args[0].error.details, ["name must be text"]);
    });
  });
});
