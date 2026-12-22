import type { IUsersRepository, NewUser } from "./IUsersRepository";
import { SDBUser } from "@sproot/common/database/SDBUser";
import { Knex } from "knex";
import { BaseKnexRepository } from "../utils/BaseKnexRepository";

export class UsersRepository extends BaseKnexRepository implements IUsersRepository {
  constructor(connection: Knex) {
    super(connection);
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
    return this.insertAndGetIdAsync("users", { username, hash, email, role });
  }
}
