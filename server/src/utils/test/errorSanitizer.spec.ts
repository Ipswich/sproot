import { assert } from "chai";
import * as sinon from "sinon";
import { logger } from "../../logger";
import { GENERIC_ERROR_MESSAGE, safeErrorMessage } from "../errorSanitizer";

describe("errorSanitizer", () => {
  afterEach(() => {
    sinon.restore();
  });

  it("logs the error as a field and returns the generic message", () => {
    const error = sinon.stub(logger, "error") as unknown as sinon.SinonStub;
    const failure = new Error("relation does not exist");

    assert.equal(safeErrorMessage(failure), GENERIC_ERROR_MESSAGE);
    assert.deepEqual(error.firstCall.args, [GENERIC_ERROR_MESSAGE, { err: failure }]);
  });
});
