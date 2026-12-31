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

  it("ignores fields that cannot be set", () => {
    const extra = { id: 9, hash: "x" };
    assert.deepEqual(validateUserChanges({ ...extra, role: "admin" }), {
      value: { role: "admin" },
    });
    assert.deepEqual(validateNewUser({ ...extra, ...USER }), { value: { ...USER, email: null } });
  });

  it("reads an empty email as null", () => {
    for (const email of ["", "  ", null]) {
      assert.deepEqual(validateUserChanges({ email }), { value: { email: null } });
    }
  });

  for (const [fields, error] of [
    [{ username: "  " }, "username must be 1 to 32 characters"],
    [{ username: "a\nb" }, "username must be 1 to 32 characters"],
    [{ password: "é".repeat(37) }, PASSWORD_ERROR],
    [{ email: "ada" }, "email must be an email address or null"],
  ] as const) {
    it(`rejects ${JSON.stringify(fields)}`, () => {
      assert.deepEqual(validateUserChanges(fields), { errors: [error] });
    });
  }

  it("lists every invalid field", () => {
    const invalid = { username: " ", password: "é".repeat(37), email: "ada" };
    const errors = [
      "username must be 1 to 32 characters",
      PASSWORD_ERROR,
      "email must be an email address or null",
    ];
    assert.deepEqual(validateUserChanges(invalid), { errors });
    assert.deepEqual(validateNewUser({ ...USER, ...invalid }), { errors });
  });

  it("counts the longest password in bytes", () => {
    assert.isNull(passwordError("a".repeat(72), "password"));
    assert.equal(passwordError("a".repeat(73), "password"), PASSWORD_ERROR);
  });
});
