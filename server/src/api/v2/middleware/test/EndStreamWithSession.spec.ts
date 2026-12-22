import { EventEmitter } from "node:events";
import { assert } from "chai";
import { Request, Response } from "express";
import * as sinon from "sinon";
import { DI_KEYS } from "../../../../utils/DependencyInjectionConstants";
import { endStreamWithSession } from "../EndStreamWithSession";

describe("EndStreamWithSession", () => {
  const session = (role: string) => ({ user: { id: 1, role }, expiresAt: new Date() });
  let clock: sinon.SinonFakeTimers;
  let service: { enabled: boolean; getSessionAsync: sinon.SinonStub };
  let warn: sinon.SinonStub;
  let response: EventEmitter & { destroy: sinon.SinonStub };
  let next: sinon.SinonStub;

  beforeEach(() => {
    clock = sinon.useFakeTimers();
    service = { enabled: true, getSessionAsync: sinon.stub().resolves(session("admin")) };
    warn = sinon.stub();
    response = Object.assign(new EventEmitter(), { destroy: sinon.stub() });
    response.destroy.callsFake(() => response.emit("close"));
    next = sinon.stub();
  });

  afterEach(() => sinon.restore());

  function open() {
    const services: Record<string, unknown> = {
      [DI_KEYS.AuthenticationService]: service,
      [DI_KEYS.Logger]: { warn },
    };
    const request = {
      app: { get: (key: string) => services[key] },
      headers: { authorization: "Bearer abc" },
    } as unknown as Request;
    endStreamWithSession("admin")(request, response as unknown as Response, next);
    assert.isTrue(next.calledOnce);
  }

  it("keeps the stream open while the session lasts", async () => {
    open();
    await clock.tickAsync(20_000);
    assert.isTrue(service.getSessionAsync.alwaysCalledWith("abc"));
    assert.isAbove(service.getSessionAsync.callCount, 1);
    assert.isTrue(response.destroy.notCalled);
  });

  for (const [name, result] of [
    ["the session ends", null],
    ["the user's role falls below the minimum", session("operator")],
  ] as const) {
    it(`closes the stream once ${name}, then stops checking`, async () => {
      open();
      await clock.tickAsync(5_000);
      service.getSessionAsync.resolves(result);
      await clock.tickAsync(5_000);
      assert.isTrue(response.destroy.calledOnce);
      await clock.tickAsync(20_000);
      assert.equal(service.getSessionAsync.callCount, 2);
    });
  }

  it("keeps the stream open when a check fails, and checks again", async () => {
    service.getSessionAsync.onFirstCall().rejects(new Error("boom"));
    service.getSessionAsync.onSecondCall().resolves(null);
    open();
    await clock.tickAsync(5_000);
    assert.isTrue(warn.calledOnce);
    assert.isTrue(response.destroy.notCalled);
    await clock.tickAsync(5_000);
    assert.isTrue(response.destroy.calledOnce);
  });

  it("stops checking when the client disconnects", async () => {
    open();
    response.emit("close");
    await clock.tickAsync(20_000);
    assert.isTrue(service.getSessionAsync.notCalled);
  });

  it("checks nothing while authentication is off", async () => {
    service.enabled = false;
    open();
    await clock.tickAsync(20_000);
    assert.isTrue(service.getSessionAsync.notCalled);
  });
});
