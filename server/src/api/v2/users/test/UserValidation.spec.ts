import { assert } from "chai";
import { passwordError, validateNewUser, validateUserChanges } from "../handlers/UserValidation";

const USER = { username: "ada", password: "tomatoes", role: "viewer" as const };
const PASSWORD_ERROR = "password must be at least 8 characters and at most 72 bytes";

describe("UserValidation", () => {
  it("accepts a new user, trims it, and defaults the email to null", () => {
    assert.deepEqual(validateNewUser({ ...USER, username: " ada " }), {
      value: { ...USER, email: null },
    });
    assert.deepEqual(validateNewUser({ ...USER, email: " ada@example.com " }), {
      value: { ...USER, email: "ada@example.com" },
    });
  });

  it("lists every missing field of a new user", () => {
    const errors = ["username", "password", "role"].map(
      (name) => `Missing required field: ${name}`,
    );
    for (const body of [{}, undefined, null, "text"]) {
      assert.deepEqual(validateNewUser(body), { errors });
    }
  });

  it("ignores fields that cannot be set", () => {
    assert.deepEqual(validateUserChanges({ id: 9, hash: "x", role: "admin" }), {
      value: { role: "admin" },
    });
  });

  it("reads an empty email as null", () => {
    assert.deepEqual(validateUserChanges({ email: "" }), { value: { email: null } });
  });

  for (const [fields, error] of [
    [{ username: "  " }, "username must be 1 to 32 characters"],
    [{ username: "a".repeat(33) }, "username must be 1 to 32 characters"],
    [{ username: "a\nb" }, "username must be 1 to 32 characters"],
    [{ username: 5 }, "username must be 1 to 32 characters"],
    [{ password: "short" }, PASSWORD_ERROR],
    [{ password: 12345678 }, PASSWORD_ERROR],
    [{ password: "é".repeat(37) }, PASSWORD_ERROR],
    [{ email: "ada" }, "email must be an email address or null"],
    [{ email: 5 }, "email must be an email address or null"],
    [{ role: "root" }, "role must be one of viewer, operator, admin"],
  ] as const) {
    it(`rejects ${JSON.stringify(fields)}`, () => {
      assert.deepEqual(validateUserChanges(fields), { errors: [error] });
    });
  }

  it("counts the longest password in bytes", () => {
    assert.isNull(passwordError("a".repeat(72), "password"));
    assert.equal(passwordError("a".repeat(73), "password"), PASSWORD_ERROR);
  });
});
