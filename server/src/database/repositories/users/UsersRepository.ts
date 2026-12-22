import {
  UsernameTakenError,
  type IUsersRepository,
  type NewUser,
  type UserChanges,
} from "./IUsersRepository";
import { IUser } from "@sproot/common/authentication/IUser";
import { SDBUser } from "@sproot/common/database/SDBUser";
import { Knex } from "knex";
import { BaseKnexRepository } from "../utils/BaseKnexRepository";

const UNIQUE_VIOLATION_ERROR_CODE = "23505";

export class UsersRepository extends BaseKnexRepository implements IUsersRepository {
  constructor(connection: Knex) {
    super(connection);
  }

  async getAllAsync(): Promise<IUser[]> {
    return this.connection("users")
      .select("id", "username", "email", "role")
      .orderByRaw("lower(username)");
  }

  async getByIdAsync(id: number): Promise<SDBUser | null> {
    const user = await this.connection<SDBUser>("users")
      .where("id", id)
      .first("id", "username", "hash", "email", "role");
    return user ?? null;
  }

  async getByUsernameAsync(username: string): Promise<SDBUser | null> {
    const user = await this.connection<SDBUser>("users")
      .whereRaw("lower(username) = lower(?)", [username])
      .first("id", "username", "hash", "email", "role");
    return user ?? null;
  }

  async countAsync(): Promise<number> {
    const result = await this.connection("users").count<{ count: string }[]>("* as count");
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
      await this.connection("users").where("id", id).update(changes);
    } catch (error) {
      throw toUsernameTakenError(error, changes.username);
    }
  }

  async deleteAsync(id: number): Promise<void> {
    await this.connection("users").where("id", id).delete();
  }

  async lockAdminIdsAsync(): Promise<number[]> {
    const rows = await this.connection("users")
      .where("role", "admin")
      .orderBy("id")
      .select<{ id: number }[]>("id")
      .forUpdate();
    return rows.map((row) => row.id);
  }
}

function toUsernameTakenError(error: unknown, username: string | undefined): unknown {
  const isTaken = (error as { code?: string }).code === UNIQUE_VIOLATION_ERROR_CODE;
  return isTaken && username !== undefined ? new UsernameTakenError(username) : error;
}
