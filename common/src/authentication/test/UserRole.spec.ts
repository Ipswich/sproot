import { assert } from "chai";
import { hasRole, isUserRole, USER_ROLES } from "../UserRole";

describe("UserRole", () => {
  it("gives each role the access of the roles before it", () => {
    const access = USER_ROLES.map((role) => USER_ROLES.filter((minimum) => hasRole(role, minimum)));
    assert.deepEqual(access, [["viewer"], ["viewer", "operator"], ["viewer", "operator", "admin"]]);
  });

  it("recognizes only known roles", () => {
    assert.isTrue(isUserRole("operator"));
    for (const value of ["root", "", undefined, null, 1, ["admin"]]) {
      assert.isFalse(isUserRole(value));
    }
  });
});
