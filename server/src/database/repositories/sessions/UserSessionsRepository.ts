import { IUser } from "@sproot/common/authentication/IUser";
import { SDBUserSession } from "@sproot/common/database/SDBUserSession";
import { Knex } from "knex";
import { BaseKnexRepository } from "../utils/BaseKnexRepository";
import type { ActiveSession, IUserSessionsRepository } from "./IUserSessionsRepository";

const TABLE = "user_sessions";

export class UserSessionsRepository extends BaseKnexRepository implements IUserSessionsRepository {
  constructor(connection: Knex) {
    super(connection);
  }

  async addAsync({ tokenHash, userId, expiresAt }: SDBUserSession): Promise<void> {
    await this.connection(TABLE).insert({
      token_hash: tokenHash,
      user_id: userId,
      expires_at: expiresAt,
    });
  }

  async getActiveAsync(tokenHash: string, now: Date): Promise<ActiveSession | null> {
    const row = await this.connection(TABLE)
      .join("users", "users.id", `${TABLE}.user_id`)
      .where("token_hash", tokenHash)
      .where("expires_at", ">", now)
      .first<(IUser & { expires_at: Date }) | undefined>(
        "users.id",
        "users.username",
        "users.email",
        "users.role",
        "expires_at",
      );
    if (!row) {
      return null;
    }
    const { expires_at, ...user } = row;
    return { user, expiresAt: expires_at };
  }

  async extendAsync(tokenHash: string, expiresAt: Date): Promise<void> {
    await this.connection(TABLE).where("token_hash", tokenHash).update({ expires_at: expiresAt });
  }

  async deleteAsync(tokenHash: string): Promise<void> {
    await this.connection(TABLE).where("token_hash", tokenHash).delete();
  }

  async deleteForUserAsync(userId: number, exceptTokenHash?: string): Promise<void> {
    const query = this.connection(TABLE).where("user_id", userId);
    if (exceptTokenHash !== undefined) {
      query.whereNot("token_hash", exceptTokenHash);
    }
    await query.delete();
  }

  async deleteExpiredAsync(now: Date): Promise<void> {
    await this.connection(TABLE).where("expires_at", "<=", now).delete();
  }
}
