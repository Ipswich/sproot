/** From least to most access. Each role can do everything the roles before it can. */
export const USER_ROLES = ["viewer", "operator", "admin"] as const;

export type UserRole = (typeof USER_ROLES)[number];
