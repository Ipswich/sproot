import type { UserRole } from "../authentication/UserRole";

type SDBUser = {
  id: number;
  username: string;
  hash: string;
  email: string | null;
  role: UserRole;
};

export type { SDBUser };
