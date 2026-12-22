import { SDBUser } from "@sproot/common/database/SDBUser";

export type NewUser = Omit<SDBUser, "id">;

export interface IUsersRepository {
  /** Finds a user by username, ignoring case. */
  getByUsernameAsync(username: string): Promise<SDBUser | null>;
  countAsync(): Promise<number>;
  /** Returns the id of the new user. */
  addAsync(user: NewUser): Promise<number>;
}
