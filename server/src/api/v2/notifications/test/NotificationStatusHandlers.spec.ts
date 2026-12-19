import { assert } from "chai";
import sinon from "sinon";
import { Request, Response } from "express";
import { AppriseClient } from "../../../../notifications/AppriseClient";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { getAsync } from "../handlers/NotificationStatusHandlers";

function createRequest(appriseClient: AppriseClient | undefined): { req: Request; res: Response } {
  const req = {
    app: { get: (key: string) => (key === DI_KEYS.AppriseClient ? appriseClient : undefined) },
  } as unknown as Request;
  const res = {
    locals: { defaultProperties: { timestamp: new Date().toISOString(), requestId: "1234" } },
  } as unknown as Response;
  return { req, res };
}

describe("NotificationStatusHandlers.ts", function () {
  it("reports delivery as disabled when Apprise is not configured", async function () {
    const { req, res } = createRequest(undefined);

    const response = await getAsync(req, res);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.content!.data, { enabled: false, reachable: null });
  });

  for (const reachable of [true, false]) {
    it(`reports whether Apprise is reachable (${reachable})`, async function () {
      const client = {
        isReachableAsync: sinon.stub().resolves(reachable),
      } as unknown as AppriseClient;
      const { req, res } = createRequest(client);

      const response = await getAsync(req, res);

      assert.deepEqual(response.content!.data, { enabled: true, reachable });
    });
  }
});
