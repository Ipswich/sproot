import { SDBNotificationDestination } from "@sproot/common/database/SDBNotificationDestination";

export type NewNotificationDestination = Omit<SDBNotificationDestination, "id" | "appriseUrl"> & {
  appriseUrl: string;
};

/** Fields to change. `appriseUrl` and `scheme` change together. */
export type NotificationDestinationChanges = Partial<
  Omit<SDBNotificationDestination, "id" | "appriseUrl" | "scheme">
> & { appriseUrl?: string; scheme?: string };

export interface INotificationDestinationsRepository {
  getAllAsync(): Promise<SDBNotificationDestination[]>;
  getByIdAsync(id: number): Promise<SDBNotificationDestination | undefined>;
  addAsync(destination: NewNotificationDestination): Promise<number>;
  /** Returns the number of rows changed. */
  updateAsync(id: number, changes: NotificationDestinationChanges): Promise<number>;
  /** Returns the number of rows deleted. */
  deleteAsync(id: number): Promise<number>;
}
