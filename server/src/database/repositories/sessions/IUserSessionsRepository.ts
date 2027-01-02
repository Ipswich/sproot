import { IUser } from "@sproot/common/authentication/IUser";
import { UserSession } from "../../../authentication/UserSession";

export type ActiveSession = { user: IUser; expiresAt: Date };

export interface IUserSessionsRepository {
  addAsync(session: UserSession): Promise<void>;
  /** The session's user and expiry, or null when the session does not exist or expired by `now`. */
  getActiveAsync(tokenHash: string, now: Date): Promise<ActiveSession | null>;
  extendAsync(tokenHash: string, expiresAt: Date): Promise<void>;
  deleteAsync(tokenHash: string): Promise<void>;
  /** Ends a user's sessions, except the one to keep. */
  deleteForUserAsync(userId: number, exceptTokenHash?: string): Promise<void>;
  deleteExpiredAsync(now: Date): Promise<void>;
}
