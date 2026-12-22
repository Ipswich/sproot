import { IUser } from "@sproot/common/authentication/IUser";
import type { UserRole } from "@sproot/common/authentication/UserRole";
import { SDBUser } from "@sproot/common/database/SDBUser";
import type { ISprootDB, ISprootTransaction } from "../database/ISprootDB";
import type { UserChanges } from "../database/repositories/users/IUsersRepository";
import { hashPasswordAsync, verifyPasswordAsync } from "./Passwords";

export type UserInput = {
  username: string;
  password: string;
  email: string | null;
  role: UserRole;
};

/** Thrown when a change would leave no admin to manage users. */
export class LastAdminError extends Error {
  constructor() {
    super("At least one admin is required.");
  }
}

/** Manages accounts. Changing a password ends the user's other sessions. */
export class UserService {
  readonly #db: Pick<ISprootDB, "users" | "runInTransactionAsync">;

  constructor(db: Pick<ISprootDB, "users" | "runInTransactionAsync">) {
    this.#db = db;
  }

  getAllAsync(): Promise<IUser[]> {
    return this.#db.users.getAllAsync();
  }

  async getByIdAsync(id: number): Promise<IUser | null> {
    const user = await this.#db.users.getByIdAsync(id);
    return user && toUser(user);
  }

  async addAsync({ username, password, email, role }: UserInput): Promise<IUser> {
    const hash = await hashPasswordAsync(password);
    const id = await this.#db.users.addAsync({ username, hash, email, role });
    return { id, username, email, role };
  }

  /**
   * Returns the updated user, or null when there is none. `sessionTokenHash` is the caller's
   * session, which stays open when admins change their own password.
   */
  async updateAsync(
    id: number,
    { password, ...fields }: Partial<UserInput>,
    sessionTokenHash?: string,
  ): Promise<IUser | null> {
    const changes: UserChanges = { ...fields };
    if (password !== undefined) {
      changes.hash = await hashPasswordAsync(password);
    }
    return this.#db.runInTransactionAsync(async (transaction) => {
      if (changes.role !== undefined && changes.role !== "admin") {
        await assertNotLastAdminAsync(transaction, id);
      }
      const user = await transaction.users.getByIdAsync(id);
      if (!user) {
        return null;
      }
      await transaction.users.updateAsync(id, changes);
      if (changes.hash !== undefined) {
        await transaction.userSessions.deleteForUserAsync(id, sessionTokenHash);
      }
      return toUser({ ...user, ...changes });
    });
  }

  /** Returns whether there was a user to delete. */
  async deleteAsync(id: number): Promise<boolean> {
    return this.#db.runInTransactionAsync(async (transaction) => {
      await assertNotLastAdminAsync(transaction, id);
      if (!(await transaction.users.getByIdAsync(id))) {
        return false;
      }
      await transaction.users.deleteAsync(id);
      return true;
    });
  }

  /**
   * Makes the user an admin with the given password and ends their sessions, or adds them when there
   * is no such user.
   */
  async resetAdminAsync(username: string, password: string): Promise<"created" | "reset"> {
    const user = await this.#db.users.getByUsernameAsync(username);
    if (!user) {
      await this.addAsync({ username, password, email: null, role: "admin" });
      return "created";
    }
    await this.updateAsync(user.id, { password, role: "admin" });
    return "reset";
  }

  /** Returns false, changing nothing, when the current password is wrong. */
  async changeOwnPasswordAsync(
    id: number,
    currentPassword: string,
    newPassword: string,
    sessionTokenHash: string,
  ): Promise<boolean> {
    const user = await this.#db.users.getByIdAsync(id);
    if (!(await verifyPasswordAsync(currentPassword, user?.hash))) {
      return false;
    }
    return (await this.updateAsync(id, { password: newPassword }, sessionTokenHash)) !== null;
  }
}

async function assertNotLastAdminAsync(transaction: ISprootTransaction, id: number): Promise<void> {
  const adminIds = await transaction.users.lockAdminIdsAsync();
  if (adminIds.length === 1 && adminIds[0] === id) {
    throw new LastAdminError();
  }
}

function toUser({ id, username, email, role }: SDBUser): IUser {
  return { id, username, email, role };
}
