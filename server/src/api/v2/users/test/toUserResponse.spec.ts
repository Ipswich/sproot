import { assert } from "chai";
import { UserWithHash } from "../../../../authentication/UserWithHash";
import { toUserResponse } from "../toUserResponse";

describe("toUserResponse", () => {
  const row: UserWithHash = {
    id: 1,
    username: "robin",
    hash: "$2b$10$hash",
    email: "robin@example.com",
    role: "operator",
  };

  it("sends the user without the password hash", () => {
    assert.deepEqual(toUserResponse(row), {
      id: 1,
      username: "robin",
      email: "robin@example.com",
      role: "operator",
    });
  });

  it("sends null for a user without an email address", () => {
    assert.isNull(toUserResponse({ ...row, email: null }).email);
  });
});
