import type { UserRole } from "@sproot/common/authentication/UserRole";

export type UserWithHash = {
  id: number;
  username: string;
  hash: string;
  email: string | null;
  role: UserRole;
};
