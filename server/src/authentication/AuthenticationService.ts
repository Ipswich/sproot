import { createHash, randomBytes } from "node:crypto";
import { IUser } from "@sproot/common/authentication/IUser";
import winston from "winston";
import type {
  ActiveSession,
  IUserSessionsRepository,
} from "../database/repositories/sessions/IUserSessionsRepository";
import type { IUsersRepository } from "../database/repositories/users/IUsersRepository";
import { AuthenticationConfig } from "./AuthenticationConfig";
import { hashPasswordAsync, verifyPasswordAsync } from "./Passwords";

const TOKEN_BYTES = 32;

export type NewSession = ActiveSession & { token: string };

export type DefaultUser = {
  username: string | undefined;
  password: string | undefined;
  email: string | undefined;
};

/** Logs users in and out, and resolves session tokens to users. Only a hash of each token is stored. */
export class AuthenticationService {
  readonly #users: IUsersRepository;
  readonly #sessions: IUserSessionsRepository;
  readonly #config: AuthenticationConfig;
  readonly #logger: winston.Logger;

  constructor(
    users: IUsersRepository,
    sessions: IUserSessionsRepository,
    config: AuthenticationConfig,
    logger: winston.Logger,
  ) {
    this.#users = users;
    this.#sessions = sessions;
    this.#config = config;
    this.#logger = logger;
  }

  get enabled(): boolean {
    return this.#config.enabled;
  }

  /** The username to log in when only a password is given, or null unless there is exactly one user. */
  async getOnlyUsernameAsync(): Promise<string | null> {
    const users = await this.#users.getAllAsync();
    return users.length === 1 ? users[0]!.username : null;
  }

  /** Starts a session, or returns null when the username or password is wrong. */
  async loginAsync(username: string, password: string): Promise<NewSession | null> {
    const record = await this.#users.getByUsernameAsync(username);
    const passwordMatches = await verifyPasswordAsync(password, record?.hash);
    if (!record || !passwordMatches) {
      return null;
    }

    const now = new Date();
    await this.#sessions.deleteExpiredAsync(now);
    const token = randomBytes(TOKEN_BYTES).toString("base64url");
    const expiresAt = this.#expiryFrom(now);
    await this.#sessions.addAsync({ tokenHash: hashToken(token), userId: record.id, expiresAt });
    const user: IUser = {
      id: record.id,
      username: record.username,
      email: record.email,
      role: record.role,
    };
    return { token, user, expiresAt };
  }

  /** The active session for a token, or null when the token is unknown or expired. */
  getSessionAsync(token: string): Promise<ActiveSession | null> {
    return this.#sessions.getActiveAsync(hashToken(token), new Date());
  }

  /** Extends a session past half its duration and returns the new expiry, or null when it is not due. */
  async extendIfDueAsync(token: string, expiresAt: Date): Promise<Date | null> {
    const now = new Date();
    if (expiresAt.getTime() - now.getTime() > this.#config.sessionDurationMs / 2) {
      return null;
    }
    const extended = this.#expiryFrom(now);
    await this.#sessions.extendAsync(hashToken(token), extended);
    return extended;
  }

  logoutAsync(token: string): Promise<void> {
    return this.#sessions.deleteAsync(hashToken(token));
  }

  /**
   * Creates the default admin when authentication is on and there are no users. Once any user exists
   * the defaults are ignored.
   */
  async createDefaultUserAsync({ username, password, email }: DefaultUser): Promise<void> {
    if (!this.#config.enabled || (await this.#users.countAsync()) > 0) {
      return;
    }
    if (!username || !password) {
      this.#logger.warn(
        "There are no users, and DEFAULT_USER and DEFAULT_USER_PASSWORD are not both set, so nobody can log in.",
      );
      return;
    }
    await this.#users.addAsync({
      username,
      hash: await hashPasswordAsync(password),
      email: email || null,
      role: "admin",
    });
    this.#logger.info("There were no users, so the default user was created.");
  }

  #expiryFrom(now: Date): Date {
    return new Date(now.getTime() + this.#config.sessionDurationMs);
  }
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
