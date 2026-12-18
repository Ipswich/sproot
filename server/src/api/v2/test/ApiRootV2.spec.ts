import { assert } from "chai";
import express from "express";
import * as sinon from "sinon";
import { DI_KEYS } from "../../../utils/DependencyInjectionConstants";
import ApiRootV2 from "../ApiRootV2";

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
        body: { name: "s" },
        query: { x: "1" },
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
          "sproot.http.request.body": { name: "s" },
          "sproot.http.request.query": { x: "1" },
          "sproot.http.response.status_code": 500,
          "sproot.http.request.id": "abc123",
          "sproot.error.name": "DatabaseError",
          "sproot.error.details": ["boom"],
        },
      ]);
    });

    it("does not log other errors", () => {
      const { handler, logger, req, res } = setUp();

      handler(
        { status: 400, name: "Bad Request" },
        req as unknown as express.Request,
        res as unknown as express.Response,
        sinon.stub() as unknown as express.NextFunction,
      );

      assert.isTrue(res.status.calledOnceWith(400));
      assert.isTrue(logger.error.notCalled);
    });
  });
});
