import type { UserRole } from "@sproot/common/authentication/UserRole";

export const ROLE_COLORS: Record<UserRole, string> = {
  viewer: "gray",
  operator: "blue",
  admin: "grape",
};

export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  viewer: "Can look at everything except users, backups and logs.",
  operator: "Can also control outputs, and edit automations and journals.",
  admin: "Can do everything, including managing devices, users and backups.",
};
