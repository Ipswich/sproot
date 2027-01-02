import { assert } from "chai";
import { Request } from "express";
import { readQuery } from "../readQuery";

describe("readQuery", () => {
  it("returns the query as the validator left it", () => {
    const query = { automationId: 3, open: false, limit: 100 };

    assert.strictEqual(readQuery<typeof query>({ query } as unknown as Request), query);
  });
});
