import { IUser } from "@sproot/common/authentication/IUser";
import { UserWithHash } from "../../../authentication/UserWithHash";

export type NewUser = Omit<UserWithHash, "id">;
export type UserChanges = Partial<NewUser>;

/** Thrown when a username is already in use, ignoring case. */
export class UsernameTakenError extends Error {
  constructor(username: string) {
    super(`The username ${username} is already in use.`);
  }
}

export interface IUsersRepository {
  /** All users, without their password hashes, in order of username. */
  getAllAsync(): Promise<IUser[]>;
  getByIdAsync(id: number): Promise<UserWithHash | null>;
  /** Finds a user by username, ignoring case. */
  getByUsernameAsync(username: string): Promise<UserWithHash | null>;
  countAsync(): Promise<number>;
  /** Returns the id of the new user, or throws `UsernameTakenError`. */
  addAsync(user: NewUser): Promise<number>;
  /** Throws `UsernameTakenError` when renaming to a username in use. */
  updateAsync(id: number, changes: UserChanges): Promise<void>;
  deleteAsync(id: number): Promise<void>;
  /**
   * Returns the ids of the admins and locks their rows until the transaction ends, so that two
   * requests at once cannot each remove the other's admin.
   */
  lockAdminIdsAsync(): Promise<number[]>;
}
