type SDBUserSession = {
  /** SHA-256 of the session token, in hex. The token itself is never stored. */
  tokenHash: string;
  userId: number;
  expiresAt: Date;
};

export type { SDBUserSession };
