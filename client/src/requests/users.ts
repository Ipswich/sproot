import type { IUser } from "@sproot/common/authentication/IUser";
import type { UserRole } from "@sproot/common/authentication/UserRole";
import { requestAsync } from "./api";

export type UserFields = {
  username: string;
  password: string;
  email: string | null;
  role: UserRole;
};

export function getUsersAsync(): Promise<IUser[]> {
  return requestAsync("GET", "/users", "Failed to load users.");
}

export function addUserAsync(user: UserFields): Promise<IUser> {
  return requestAsync("POST", "/users", "Failed to add the user.", user);
}

export function updateUserAsync(
  id: number,
  changes: Partial<UserFields>,
): Promise<IUser> {
  return requestAsync(
    "PATCH",
    `/users/${id}`,
    "Failed to update the user.",
    changes,
  );
}

export async function deleteUserAsync(id: number): Promise<void> {
  await requestAsync("DELETE", `/users/${id}`, "Failed to delete the user.");
}

export async function changeOwnPasswordAsync(
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  await requestAsync(
    "PUT",
    "/users/me/password",
    "Failed to change the password.",
    { currentPassword, newPassword },
  );
}
