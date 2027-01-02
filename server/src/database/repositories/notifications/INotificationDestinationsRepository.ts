import { NotificationDestination } from "../../../notifications/NotificationDestination";

export type NewNotificationDestination = Omit<NotificationDestination, "id" | "appriseUrl"> & {
  appriseUrl: string;
};

/** Fields to change. `appriseUrl` and `scheme` change together. */
export type NotificationDestinationChanges = Partial<
  Omit<NotificationDestination, "id" | "appriseUrl" | "scheme">
> & { appriseUrl?: string; scheme?: string };

export interface INotificationDestinationsRepository {
  getAllAsync(): Promise<NotificationDestination[]>;
  getByIdAsync(id: number): Promise<NotificationDestination | undefined>;
  addAsync(destination: NewNotificationDestination): Promise<number>;
  /** Returns the number of rows changed. */
  updateAsync(id: number, changes: NotificationDestinationChanges): Promise<number>;
  /** Returns the number of rows deleted. */
  deleteAsync(id: number): Promise<number>;
}
