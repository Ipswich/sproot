import type {
  PasswordChange,
  User,
  UserCreate,
  UserUpdate,
} from "@sproot/common/api/v2/Schemas";
import { requestAsync } from "./api";

export function getUsersAsync(): Promise<User[]> {
  return requestAsync("GET", "/users", "Failed to load users.");
}

export function addUserAsync(user: UserCreate): Promise<User> {
  return requestAsync("POST", "/users", "Failed to add the user.", user);
}

export function updateUserAsync(
  id: number,
  changes: UserUpdate,
): Promise<User> {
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
    { currentPassword, newPassword } satisfies PasswordChange,
  );
}
