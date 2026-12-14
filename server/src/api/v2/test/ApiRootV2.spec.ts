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
});
