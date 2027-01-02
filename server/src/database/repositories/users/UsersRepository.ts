import {
  UsernameTakenError,
  type IUsersRepository,
  type NewUser,
  type UserChanges,
} from "./IUsersRepository";
import { IUser } from "../../../authentication/IUser";
import { UserWithHash } from "../../../authentication/UserWithHash";
import { Knex } from "knex";
import { BaseKnexRepository } from "../utils/BaseKnexRepository";
import { isUniqueViolation } from "../utils/isUniqueViolation";

const USERNAME_CONSTRAINT = "users_username_unique";

export class UsersRepository extends BaseKnexRepository implements IUsersRepository {
  constructor(connection: Knex) {
    super(connection);
  }

  async getAllAsync(): Promise<IUser[]> {
    return this.table("users")
      .select("id", "username", "email", "role")
      .orderByRaw("lower(username)");
  }

  async getByIdAsync(id: number): Promise<UserWithHash | null> {
    const user = await this.table("users")
      .where("id", id)
      .first("id", "username", "hash", "email", "role");
    return user ?? null;
  }

  async getByUsernameAsync(username: string): Promise<UserWithHash | null> {
    const user = await this.table("users")
      .whereRaw("lower(username) = lower(?)", [username])
      .first("id", "username", "hash", "email", "role");
    return user ?? null;
  }

  async countAsync(): Promise<number> {
    const result = await this.table("users").count<{ count: string }[]>("* as count");
    return Number(result[0]!.count);
  }

  async addAsync(user: NewUser): Promise<number> {
    const { username, hash, email, role } = user;
    try {
      return await this.insertAndGetIdAsync("users", { username, hash, email, role });
    } catch (error) {
      throw toUsernameTakenError(error, username);
    }
  }

  async updateAsync(id: number, changes: UserChanges): Promise<void> {
    if (Object.keys(changes).length === 0) {
      return;
    }
    try {
      await this.table("users").where("id", id).update(changes);
    } catch (error) {
      throw toUsernameTakenError(error, changes.username);
    }
  }

  async deleteAsync(id: number): Promise<void> {
    await this.table("users").where("id", id).delete();
  }

  async lockAdminIdsAsync(): Promise<number[]> {
    const rows = await this.table("users")
      .where("role", "admin")
      .orderBy("id")
      .select("id")
      .forUpdate();
    return rows.map((row) => row.id);
  }
}

function toUsernameTakenError(error: unknown, username: string | undefined): unknown {
  const isTaken = isUniqueViolation(error, [USERNAME_CONSTRAINT]);
  return isTaken && username !== undefined ? new UsernameTakenError(username) : error;
}
