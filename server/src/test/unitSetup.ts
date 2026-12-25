import sinon from "sinon";

/** Restores sinon's default sandbox after every unit test, once the spec's own hooks have run. */
export const mochaHooks: Mocha.RootHookObject = {
  afterEach() {
    sinon.restore();
  },
};
