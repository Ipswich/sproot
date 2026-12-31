import { User } from "@sproot/common/api/v2/Schemas";
import { IUser } from "@sproot/common/authentication/IUser";

export function toUserResponse(user: IUser): User {
  return { id: user.id, username: user.username, email: user.email, role: user.role };
}
